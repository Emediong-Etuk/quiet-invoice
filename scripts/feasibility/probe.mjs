/**
 * Which confidential routes does the production 1Click API let us quote?
 *
 * Safe by construction: every quote is `dry: true` (no deposit address), and the
 * wallet is random, in-memory only and never funded.
 *
 * ONE_CLICK_API_KEY (optional) is sent as X-API-Key and never printed.
 * Exit codes: 0 = every confidential route quoted, 2 = partner key required,
 * 1 = any other failure.
 */
import { createIntentSignerViem, IntentsSDK, VersionedNonceBuilder } from '@defuse-protocol/intents-sdk';
import { verifyQuoteSignature } from '@defuse-protocol/one-click-sdk-typescript';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

const API = 'https://1click.chaindefuser.com';
const USDT_BNB = 'nep141:bnb-0x55d398326f99059ff775485246999027b3197955.omdep.near';
const USDC_BASE = 'nep141:base-0x833589fcd6edb6e08f4c7c32d4f71b54bda02913.omft.near';
const CONF = 'CONFIDENTIAL_INTENTS';
const key = process.env.ONE_CLICK_API_KEY;

async function call(path, { body, bearer } = {}) {
  const res = await fetch(API + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      'content-type': 'application/json',
      ...(key ? { 'x-api-key': key } : {}),
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
    },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

/** Empty intent = ownership proof; it cannot move tokens. */
async function walletSession(account) {
  const sdk = new IntentsSDK({
    referral: 'quietinvoice',
    env: 'production',
    rpc: { 'near:mainnet': ['https://rpc.mainnet.near.org'] },
  });
  const { signed } = await sdk
    .intentBuilder()
    .setDeadline(new Date(Date.now() + 5 * 60_000))
    .setNonceRandomBytes(VersionedNonceBuilder.createTimestampedNonceBytes(new Date()))
    .buildAndSign(createIntentSignerViem({ signer: account }));
  const auth = await call('/v0/auth/authenticate', { body: { signedData: signed } });
  if (!auth.json?.accessToken) return { authenticateStatus: auth.status, balancesStatus: null };
  const balances = await call('/v0/account/balances', { bearer: auth.json.accessToken });
  return { authenticateStatus: auth.status, balancesStatus: balances.status };
}

const payer = privateKeyToAccount(generatePrivateKey()).address.toLowerCase();
const supplier = privateKeyToAccount(generatePrivateKey()).address.toLowerCase();
const base = {
  dry: true,
  swapType: 'EXACT_INPUT',
  slippageTolerance: 100,
  originAsset: USDT_BNB,
  destinationAsset: USDC_BASE,
  amount: '5000000000000000000', // 5 USDT (18 decimals on BNB Chain)
  depositType: 'ORIGIN_CHAIN',
  refundType: 'ORIGIN_CHAIN',
  refundTo: payer,
  recipientType: 'DESTINATION_CHAIN',
  recipient: supplier,
  deadline: new Date(Date.now() + 2 * 3600_000).toISOString(),
};
const routes = {
  'public BNB USDT -> Base USDC (control)': {},
  'direct confidential swap, basic': { confidentiality: 'basic' },
  'direct confidential swap, advanced': { confidentiality: 'advanced' },
  'shield BNB USDT -> own private balance': { destinationAsset: USDT_BNB, recipient: payer, recipientType: CONF, confidentiality: 'basic' },
  'private balance -> supplier on Base': { depositType: CONF, refundType: CONF, confidentiality: 'basic' },
  'private balance -> supplier private balance': { depositType: CONF, refundType: CONF, recipientType: CONF, confidentiality: 'basic' },
};

const session = await walletSession(privateKeyToAccount(generatePrivateKey())).catch((e) => ({ error: e.message }));
const quotes = await Promise.all(
  Object.entries(routes).map(async ([route, change]) => {
    const { status, json } = await call('/v0/quote', { body: { ...base, ...change } });
    const q = json?.quote;
    return {
      route,
      status,
      ...(q
        ? {
            mode: json.quoteRequest?.confidentiality,
            amountIn: q.amountInFormatted,
            amountOut: q.amountOutFormatted,
            minAmountOut: q.minAmountOut,
            timeEstimateSeconds: q.timeEstimate,
            signatureValid: verifyQuoteSignature(json),
          }
        : { message: json?.message }),
    };
  }),
);

console.log(JSON.stringify({ checkedAt: new Date().toISOString(), api: API, partnerKeySent: Boolean(key), session, quotes }, null, 2));

const confidential = quotes.slice(1);
const ok = confidential.every((q) => q.status < 300 && q.mode && q.mode !== 'public' && q.signatureValid);
process.exitCode = ok ? 0 : confidential.every((q) => q.status === 401) ? 2 : 1;
