import { z } from 'zod';
import type { Hex } from 'viem';
import { ASSETS, CHAINS, SOURCE_KEYS, type AssetKey } from '@/lib/assets';
import { verifyTransfer } from '@/lib/evidence';
import { parseAmount } from '@/lib/money';
import { assertQuote, type QuoteWant } from '@/lib/quote';
import { newId } from './crypto';
import { pool } from './db';
import { deps, upstream } from './deps';
import { AppError, badRequest, conflict, notFound } from './errors';

interface Row { id: string; owner: string; asset: AssetKey; amount: string; deposit_address: Hex; tx_hash: string | null; status: string; note: string | null; expires_at: Date; created_at: Date }
const view = (r: Row) => ({ id: r.id, asset: r.asset, amount: r.amount, depositAddress: r.deposit_address, txHash: r.tx_hash, status: r.status, note: r.note, expiresAt: r.expires_at.toISOString(), createdAt: r.created_at.toISOString() });

export async function quoteTopup(owner: string, raw: unknown) {
  const { asset, amount } = z.object({ asset: z.enum(SOURCE_KEYS), amount: z.string() }).parse(raw);
  const a = ASSETS[asset];
  let units: bigint;
  try { units = parseAmount(amount, a.decimals); } catch (e) { throw badRequest((e as Error).message); }
  if (units <= 0n) throw badRequest('Enter an amount above zero');
  const want: QuoteWant = {
    swapType: 'EXACT_INPUT', slippageTolerance: 100, originAsset: a.assetId, destinationAsset: a.assetId, amount: units.toString(), depositType: 'ORIGIN_CHAIN',
    refundType: 'ORIGIN_CHAIN', refundTo: owner, recipientType: 'CONFIDENTIAL_INTENTS', recipient: owner, confidentiality: 'advanced',
  };
  const res = await deps().oneClick.quote({ dry: false, ...want, deadline: new Date(Date.now() + 3600_000).toISOString() }).catch(upstream);
  let q;
  try {
    q = assertQuote(res, want, { minimumOut: (units * 99n) / 100n, dry: false, verifySignature: deps().verifySignature });
    if (q.amountIn !== units.toString() || !/^0x[0-9a-fA-F]{40}$/.test(q.depositAddress!)) throw new Error('Quote does not match the request');
  } catch (e) {
    throw new AppError(502, 'unsafe_quote', (e as Error).message);
  }
  const { rows } = await pool().query("INSERT INTO topups (id, owner, asset, amount, deposit_address, status, expires_at) VALUES ($1,$2,$3,$4,$5,'quoted',$6) RETURNING *",
    [newId('top'), owner, asset, units.toString(), q.depositAddress, new Date(Date.now() + 30 * 60_000)]);
  return { ...view(rows[0] as Row), expected: q.amountOut, refundFee: q.refundFee ?? null, timeEstimate: q.timeEstimate };
}
export async function submitTopup(owner: string, id: string, raw: unknown) {
  const { txHash } = z.object({ txHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/) }).parse(raw);
  const { rows } = await pool().query("UPDATE topups SET tx_hash = $3, status = 'submitted' WHERE id = $1 AND owner = $2 AND (status = 'quoted' OR (status = 'submitted' AND tx_hash = $3)) RETURNING *", [id, owner, txHash.toLowerCase()])
    .catch((e) => { if (e.code === '23505') throw conflict('That transaction is already linked to a top-up'); throw e; });
  if (!rows[0]) throw notFound();
  // Only a hint to speed things up; crediting never depends on it.
  await deps().oneClick.submitDeposit(txHash, rows[0].deposit_address).catch(() => {});
  return view(rows[0] as Row);
}
async function refresh(r: Row): Promise<Row> {
  const s = await deps().oneClick.status(r.deposit_address).catch(() => null);
  let status = r.status, note = r.note;
  if (s?.status === 'SUCCESS') status = 'credited';
  else if (s?.status === 'REFUNDED') [status, note] = ['refunded', 'Returned to your wallet, less the network fee'];
  else if (s?.status === 'FAILED') [status, note] = ['failed', 'NEAR Intents reported a failure'];
  // Sent, but the tab closed before the app learned the transaction.
  else if (!r.tx_hash && s && ['KNOWN_DEPOSIT_TX', 'PROCESSING'].includes(s.status)) [status, note] = ['submitted', 'Received. Moving into your private balance.'];
  else if (r.tx_hash) {
    const a = ASSETS[r.asset];
    const seen = await verifyTransfer(deps().chain('bsc'), r.tx_hash as Hex, { token: a.contract, recipient: r.deposit_address, minimum: BigInt(r.amount), confirmations: CHAINS.bsc.confirmations }).catch(() => null);
    note = seen ? (seen.ok ? 'Confirmed on BNB Chain. Moving into your private balance.' : seen.reason) : 'BNB Chain did not respond. Checking again.';
  }
  if (status === r.status && note === r.note) return r;
  return (await pool().query('UPDATE topups SET status = $2, note = $3 WHERE id = $1 RETURNING *', [r.id, status, status === 'credited' ? null : note])).rows[0] as Row;
}
export async function listTopups(owner: string) {
  const { rows } = await pool().query("SELECT * FROM topups WHERE owner = $1 AND (status <> 'quoted' OR created_at > now() - interval '1 day') ORDER BY created_at DESC LIMIT 20", [owner]);
  return Promise.all((rows as Row[]).map(async (r) => view(['quoted', 'submitted'].includes(r.status) ? await refresh(r) : r)));
}
