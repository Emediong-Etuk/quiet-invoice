/**
 * Asks production 1Click for a dry confidential quote on every route the app offers.
 * Moves no funds: dry quotes have no deposit address, and the wallets are random.
 * Exit 0 = all routes quote, 1 = at least one does not.
 */
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { verifyQuoteSignature } from '@defuse-protocol/one-click-sdk-typescript';
import { ASSETS, DESTINATION_KEYS, label, SOURCE_KEYS } from '../src/lib/assets';
import { formatAmount, parseAmount } from '../src/lib/money';
import { assertQuote, type QuoteResponse } from '../src/lib/quote';

const address = () => privateKeyToAccount(generatePrivateKey()).address.toLowerCase();
const payer = address(), supplier = address(), CONF = 'CONFIDENTIAL_INTENTS';
const pairs = SOURCE_KEYS.flatMap((s) => DESTINATION_KEYS.map((d) => [s, d] as const));
const routes = await Promise.all(pairs.map(async ([s, d]) => {
  const amount = parseAmount('5', ASSETS[d].decimals).toString();
  const want = { swapType: 'EXACT_OUTPUT', slippageTolerance: 100, originAsset: ASSETS[s].assetId, destinationAsset: ASSETS[d].assetId, amount, depositType: CONF, refundType: CONF, refundTo: payer, recipientType: 'DESTINATION_CHAIN', recipient: supplier, confidentiality: 'advanced' };
  const route = `${label(s)} -> ${label(d)}`;
  try {
    const res = await fetch('https://1click.chaindefuser.com/v0/quote', { method: 'POST', signal: AbortSignal.timeout(30_000), headers: { 'content-type': 'application/json', ...(process.env.ONE_CLICK_API_KEY ? { 'x-api-key': process.env.ONE_CLICK_API_KEY } : {}) }, body: JSON.stringify({ ...want, dry: true, deadline: new Date(Date.now() + 3600_000).toISOString() }) });
    const json = (await res.json()) as QuoteResponse & { message?: string };
    if (!res.ok) return { route, ok: false, status: res.status, reason: json.message };
    const q = assertQuote(json, want, { minimumOut: BigInt(amount), dry: true, verifySignature: (r) => verifyQuoteSignature(r as never) });
    return { route, ok: true, status: res.status, supplierReceives: formatAmount(q.amountOut, ASSETS[d].decimals), costAtMost: formatAmount(q.amountIn, ASSETS[s].decimals, 6), seconds: q.timeEstimate };
  } catch (e) { return { route, ok: false, reason: (e as Error).message }; }
}));
console.log(JSON.stringify({ checkedAt: new Date().toISOString(), kind: 'dry quotes; no funds moved', routes }, null, 2));
process.exitCode = routes.every((r) => r.ok) ? 0 : 1;
