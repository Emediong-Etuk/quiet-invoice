/** MOCKED NEAR Intents and MOCKED chain reads. Nothing here touches a network. */
import { randomBytes } from 'node:crypto';
import { encodeAbiParameters, encodeEventTopics, erc20Abi, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { ASSETS } from '@/lib/assets';
import type { QuoteResponse } from '@/lib/quote';
import { pool } from '@/server/db';
import { OneClickError, setDepsForTests, type Deps, type ExecutionStatus } from '@/server/deps';
import { createInvoice } from '@/server/invoices';
import { livePayment, prepareSignature, reconcile, requestQuote, submitPayment } from '@/server/payments';

export const wallet = () => { const a = privateKeyToAccount(generatePrivateKey()); return { a, address: a.address.toLowerCase() }; };
export const hash = () => `0x${randomBytes(32).toString('hex')}` as Hex;
export const invoice = (o: Record<string, unknown> = {}) => ({
  reference: 'A-1', supplierName: 'Acme', supplierAddress: '0x1111111111111111111111111111111111111111', source: 'usdt-bsc', destination: 'usdc-base',
  amount: '5', minimum: '4.9', dueAt: new Date(Date.now() + 86400_000).toISOString(), description: 'secret-widgets', ...o,
});
const TREASURY = 'imt:51e8f94d77b5e90dc9852ca6113771e11e8382ce69473a75e313e41665de7cbe:';

export function mockWorld() {
  const statuses = new Map<string, ExecutionStatus>();
  const receipts = new Map<string, { status: string; blockNumber: bigint; logs: unknown[] }>();
  const w = {
    calls: { submit: 0, quote: 0 }, statuses, receipts, head: 1_000n, blockTime: () => BigInt(Math.floor(Date.now() / 1000) + 5),
    mutateQuote: (q: QuoteResponse) => q, mutatePayload: (p: Record<string, unknown>) => p, submitError: null as Error | null, signatureOk: true,
    transfer(o: { token?: Hex; to?: Hex; value?: bigint; status?: string; block?: bigint } = {}) {
      const h = hash();
      const to = o.to ?? '0x1111111111111111111111111111111111111111', from = '0x2222222222222222222222222222222222222222';
      receipts.set(h, { status: o.status ?? 'success', blockNumber: o.block ?? 900n, logs: [{
        address: o.token ?? ASSETS['usdc-base'].contract, topics: encodeEventTopics({ abi: erc20Abi, eventName: 'Transfer', args: { from, to } }),
        data: encodeAbiParameters([{ type: 'uint256' }], [o.value ?? 5_000_000n]), logIndex: 0, transactionHash: h, blockNumber: 900n, blockHash: h, transactionIndex: 0, removed: false }] });
      return h;
    },
    report(deposit: string, status: string, destination: string[] = []) {
      statuses.set(deposit, { status, quoteResponse: { quote: { depositAddress: deposit } }, swapDetails: { intentHashes: [], amountIn: '5010000000000000000', destinationChainTxHashes: destination.map((h) => ({ hash: h })) } });
    },
  };
  const quotes = new Map<string, QuoteResponse>();
  const d: Partial<Deps> = {
    salt: async () => '252812b3',
    verifySignature: () => w.signatureOk,
    chain: () => ({
      getTransactionReceipt: async ({ hash: h }: { hash: string }) => { const r = receipts.get(h); if (!r) throw new Error('not found'); return r; },
      getBlockNumber: async () => w.head, getBlock: async () => ({ timestamp: w.blockTime() }),
    }) as never,
    oneClick: {
      quote: async (b: Record<string, unknown>) => {
        w.calls.quote++;
        const deposit = randomBytes(32).toString('hex');
        const q = w.mutateQuote({ quote: { amountIn: '5060000000000000000', minAmountIn: '5010000000000000000', amountOut: String(b.amount), minAmountOut: String(b.amount), depositAddress: deposit, deadline: new Date(Date.now() + 3600_000).toISOString(), timeEstimate: 14, withdrawFee: '4800' }, quoteRequest: { ...b }, signature: 'mock', timestamp: '', correlationId: '' });
        if (q.quote.depositAddress) { quotes.set(q.quote.depositAddress, q); w.report(q.quote.depositAddress, 'PENDING_DEPOSIT'); }
        return q;
      },
      generateIntent: async (signer: string, deposit: string) => {
        const q = quotes.get(deposit)!;
        return { intent: { standard: 'erc191', payload: JSON.stringify(w.mutatePayload({ verifying_contract: 'intents.far', signer_id: signer, deadline: new Date(Date.now() + 3600_000).toISOString(), nonce: 'Vij2xgDhEPMXwHQ7fXHI9hh4FbRft5Lc+sauVV7Tk/k=', intents: [{ intent: 'transfer', receiver_id: deposit, tokens: { [`${TREASURY}${q.quoteRequest.originAsset}`]: q.quote.amountIn } }] })) } };
      },
      submitIntent: async () => { w.calls.submit++; if (w.submitError) throw w.submitError; return { intentHash: 'mock-intent' }; },
      submitDeposit: async () => ({}), status: async (a: string) => { const s = statuses.get(a); if (!s) throw new OneClickError(404, true); return s; },
      authenticate: async () => ({ accessToken: 't', expiresIn: 900 }), balances: async () => ({ balances: [] }),
    } as never,
  };
  setDepsForTests(d);
  return w;
}
export const statusOf = async (id: string) => (await pool().query('SELECT status FROM invoices WHERE id = $1', [id])).rows[0].status as string;
export async function check(id: string) { await pool().query('UPDATE payments SET checked_at = NULL WHERE invoice_id = $1', [id]); await reconcile(id); return statusOf(id); }
export async function toAuthorizing(o: Record<string, unknown> = {}, me = wallet()) {
  const { id } = await createInvoice(me.address, invoice(o));
  const q = (await requestQuote(me.address, id, crypto.randomUUID()))!;
  const { payload } = await prepareSignature(me.address, id, q.id);
  return { me, id, paymentId: q.id, payload, signature: await me.a.signMessage({ message: payload }) };
}
export async function toSubmitted(o: Record<string, unknown> = {}, me = wallet()) {
  const s = await toAuthorizing(o, me);
  await submitPayment(me.address, s.id, s.paymentId, s.signature);
  return { ...s, deposit: (await livePayment(s.id))!.deposit_address };
}
