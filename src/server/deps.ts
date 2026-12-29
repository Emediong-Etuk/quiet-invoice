import { verifyQuoteSignature } from '@defuse-protocol/one-click-sdk-typescript';
import { createPublicClient, http, type PublicClient } from 'viem';
import type { ChainKey } from '@/lib/assets';
import type { QuoteResponse } from '@/lib/quote';
import { config } from './config';
import { AppError } from './errors';

const BASE = 'https://1click.chaindefuser.com';
export class OneClickError extends Error {
  /** `definite`: the API answered with a refusal, as opposed to a timeout or server error. */
  constructor(public status: number, public definite: boolean) { super(`1Click request failed (${status || 'no response'})`); }
}
export interface ExecutionStatus {
  status: string;
  quoteResponse?: { quote?: { depositAddress?: string } };
  swapDetails: {
    intentHashes?: string[]; amountIn?: string | null; amountOut?: string | null; refundReason?: string | null;
    destinationChainTxHashes?: { hash: string }[]; originChainTxHashes?: { hash: string }[];
  };
}
export interface Balance { tokenId: string; available: string }

async function request<T>(path: string, init: { body?: unknown; bearer?: string; partner?: boolean } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method: init.body === undefined ? 'GET' : 'POST', cache: 'no-store', redirect: 'error',
      headers: {
        'content-type': 'application/json',
        ...(init.partner !== false && config().ONE_CLICK_API_KEY ? { 'x-api-key': config().ONE_CLICK_API_KEY } : {}),
        ...(init.bearer ? { authorization: `Bearer ${init.bearer}` } : {}),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body), signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new OneClickError(0, false);
  }
  // Response bodies can describe a payment, so they are never logged or passed on.
  if (!res.ok) throw new OneClickError(res.status, res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429);
  return (await res.json()) as T;
}

export const oneClick = {
  quote: (body: Record<string, unknown>) => request<QuoteResponse>('/v0/quote', { body }),
  generateIntent: (signerId: string, depositAddress: string) =>
    request<{ intent: { standard: string; payload: string } }>('/v0/generate-intent', { body: { type: 'swap_transfer', standard: 'erc191', signerId, depositAddress } }),
  submitIntent: (payload: string, signature: string) =>
    request<{ intentHash: string }>('/v0/submit-intent', { body: { type: 'swap_transfer', signedData: { standard: 'erc191', payload, signature } } }),
  submitDeposit: (txHash: string, depositAddress: string) => request<unknown>('/v0/deposit/submit', { body: { txHash, depositAddress } }),
  status: (depositAddress: string) => request<ExecutionStatus>(`/v0/status?depositAddress=${encodeURIComponent(depositAddress)}`),
  authenticate: (payload: string, signature: string) =>
    request<{ accessToken: string; expiresIn: number }>('/v0/auth/authenticate', { body: { signedData: { standard: 'erc191', payload, signature } }, partner: false }),
  balances: (bearer: string) => request<{ balances: Balance[] }>('/v0/account/balances', { bearer, partner: false }),
};

const clients = new Map<ChainKey, PublicClient>();
function chain(key: ChainKey): PublicClient {
  let c = clients.get(key);
  if (!c) {
    const url = { bsc: config().RPC_BSC, base: config().RPC_BASE, arbitrum: config().RPC_ARBITRUM }[key];
    c = createPublicClient({ transport: http(url, { timeout: 15_000, retryCount: 2 }) });
    clients.set(key, c);
  }
  return c;
}
let salt: { value: string; until: number } | undefined;
/** Current nonce salt of the intents.near contract. It rotates, and proofs made with an old one are refused. */
async function readSalt(): Promise<string> {
  if (salt && salt.until > Date.now()) return salt.value;
  const res = await fetch(config().RPC_NEAR, {
    method: 'POST', cache: 'no-store', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(10_000),
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'query', params: { request_type: 'call_function', finality: 'final', account_id: 'intents.near', method_name: 'current_salt', args_base64: 'e30=' } }),
  });
  const value = JSON.parse(Buffer.from(((await res.json()) as { result: { result: number[] } }).result.result).toString()) as string;
  if (!/^[0-9a-f]{8}$/.test(value)) throw new Error('Unexpected salt');
  salt = { value, until: Date.now() + 60_000 };
  return value;
}
export interface Deps { salt: () => Promise<string>; oneClick: typeof oneClick; chain: (k: ChainKey) => PublicClient; verifySignature: (r: QuoteResponse) => boolean }
const live: Deps = { salt: readSalt, oneClick, chain, verifySignature: (r) => verifyQuoteSignature(r as never) };
let current = live;
export const deps = () => current;
/** Tests only. Refuses to run in a production build. */
export function setDepsForTests(d?: Partial<Deps>) {
  if (process.env.NODE_ENV === 'production') throw new Error('Not available in production');
  current = d ? { ...live, ...d } : live;
}
export function upstream(e: unknown): never {
  if (e instanceof OneClickError)
    throw e.status === 401 || e.status === 403
      ? new AppError(503, 'confidential_unavailable', 'Confidential payments are unavailable right now. No public payment was attempted.')
      : new AppError(502, 'upstream', 'NEAR Intents could not price this payment. Nothing was sent.');
  throw e;
}
