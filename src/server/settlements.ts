import { CHAINS, type ChainKey } from '@/lib/assets';
import { verifyTransfer } from '@/lib/evidence';
import { hashReceipt, type ReceiptBody } from '@/lib/receipt';
import { openJson } from './crypto';
import { pool } from './db';
import { deps } from './deps';
import { conflict, notFound } from './errors';
import { getOwned, logEvent } from './invoices';

interface Row { receipt_id: string; invoice_id: string; receipt: Buffer; receipt_hash: string; verified_at: Date; published: boolean }
const read = (r: Row) => openJson<ReceiptBody>(r.receipt, `receipt:${r.receipt_id}`);
export async function receiptFor(invoiceId: string) {
  const { rows } = await pool().query('SELECT * FROM settlements WHERE invoice_id = $1', [invoiceId]);
  const r = rows[0] as Row | undefined;
  return r ? { receipt: read(r), hash: r.receipt_hash, published: r.published } : null;
}
export async function setPublished(owner: string, invoiceId: string, published: boolean) {
  await getOwned(owner, invoiceId);
  const { rowCount } = await pool().query('UPDATE settlements SET published = $2 WHERE invoice_id = $1', [invoiceId, published]);
  if (!rowCount) throw conflict('Only settled invoices have evidence to publish');
  await logEvent(pool(), invoiceId, 'business', published ? 'published' : 'unpublished');
}
const chainKey = (id: number) => (Object.keys(CHAINS) as ChainKey[]).find((k) => CHAINS[k].id === id)!;

/** Repeats the checks now instead of repeating a stored answer. */
export async function publicVerification(receiptId: string) {
  const { rows } = await pool().query('SELECT * FROM settlements WHERE receipt_id = $1', [receiptId]);
  const r = rows[0] as Row | undefined;
  if (!r) throw notFound();
  const receipt = read(r), chain = chainKey(receipt.destination.chainId);
  const [hash, evidence] = await Promise.all([
    hashReceipt(receipt),
    verifyTransfer(deps().chain(chain), receipt.destinationTxHash as `0x${string}`, {
      token: receipt.destination.contract as `0x${string}`, recipient: receipt.recipient as `0x${string}`, minimum: BigInt(receipt.minimumRequired), confirmations: 1,
    }).catch(() => null),
  ]);
  return {
    receiptId, receiptHash: r.receipt_hash, integrity: hash === r.receipt_hash,
    settlement: evidence === null ? 'unavailable' : evidence.ok && evidence.amount.toString() === receipt.amountReceived ? 'confirmed' : 'not_confirmed',
    verifiedAt: r.verified_at.toISOString(), checkedAt: new Date().toISOString(), published: r.published,
    // A transaction shows the supplier's address and amount, so it appears only if the business published it.
    transaction: r.published ? { chain, hash: receipt.destinationTxHash } : null,
  };
}
export async function publishedEvidence() {
  const { rows } = await pool().query('SELECT * FROM settlements WHERE published ORDER BY verified_at DESC LIMIT 50');
  return (rows as Row[]).map((r) => {
    const b = read(r), chain = chainKey(b.destination.chainId);
    return { receiptId: r.receipt_id, receiptHash: r.receipt_hash, chain, asset: b.destination.symbol, txHash: b.destinationTxHash, verifiedAt: r.verified_at.toISOString() };
  });
}
