import { recoverMessageAddress, type Hex } from 'viem';
import { ASSETS, CHAINS } from '@/lib/assets';
import { verifyTransfer, type EvidenceResult } from '@/lib/evidence';
import { assertPaymentPayload, encodeErc191Signature } from '@/lib/intent';
import { impliedCost } from '@/lib/money';
import { assertQuote, type QuoteResponse, type QuoteWant } from '@/lib/quote';
import { hashReceipt, receiptBody, type ReceiptBody } from '@/lib/receipt';
import { isInFlight, isPayable, type Status } from '@/lib/state';
import { blindIndex, newId, newSalt, openJson, sealJson } from './crypto';
import { pool, tx } from './db';
import { deps, OneClickError, upstream, type ExecutionStatus } from './deps';
import { AppError, conflict, notFound } from './errors';
import { getOwned, lockOwned, logEvent, readTerms, setStatus, type InvoiceRow } from './invoices';

const SIGNING_WINDOW_MS = 10 * 60_000;
const SLIPPAGE_BPS = 100;
interface StoredQuote { amountIn: string; minAmountIn: string; amountOut: string; minAmountOut: string; withdrawFee: string | null; timeEstimate: number; confidentiality: 'basic' | 'advanced'; payload?: string }
interface PaymentRow { id: string; invoice_id: string; state: string; deposit_address: string; quote: Buffer; intent_hash: string | null; note: string | null; expires_at: Date; created_at: Date; submitted_at: Date | null }
const qctx = (id: string) => `payment:${id}`;
const readQuote = (p: PaymentRow) => openJson<StoredQuote>(p.quote, qctx(p.id));

export async function livePayment(invoiceId: string) {
  const { rows } = await pool().query("SELECT * FROM payments WHERE invoice_id = $1 AND state <> 'abandoned' ORDER BY created_at DESC LIMIT 1", [invoiceId]);
  return (rows[0] as PaymentRow | undefined) ?? null;
}
export function paymentView(p: PaymentRow | null) {
  if (!p) return null;
  const { payload: _p, ...quote } = readQuote(p);
  return { id: p.id, state: p.state, ...quote, note: p.note, expiresAt: p.expires_at.toISOString(), submittedAt: p.submitted_at?.toISOString() ?? null };
}

/** A payment that once reached the network must be provably idle before another can start. */
async function assertNoEarlierMovement(invoiceId: string) {
  const { rows } = await pool().query("SELECT * FROM payments WHERE invoice_id = $1 AND state = 'abandoned' AND submitted_at IS NOT NULL", [invoiceId]);
  for (const p of rows as PaymentRow[]) {
    const s = await deps().oneClick.status(p.deposit_address).catch(upstream);
    const deadForGood = s.status === 'FAILED' && nothingPaid(s) && signatureExpired(p);
    if (s.status !== 'PENDING_DEPOSIT' && !deadForGood) throw conflict('An earlier payment attempt may still complete. Do not pay again.');
  }
}

export async function requestQuote(owner: string, invoiceId: string, idempotencyKey: string) {
  const inv = await getOwned(owner, invoiceId);
  const seen = await pool().query('SELECT * FROM payments WHERE invoice_id = $1 AND idempotency_key = $2', [invoiceId, idempotencyKey]);
  if (seen.rows[0]) return paymentView(seen.rows[0] as PaymentRow);
  if (!isPayable(inv.status)) throw conflict(isInFlight(inv.status) ? 'A payment is already in progress' : 'This invoice cannot be paid now');
  await assertNoEarlierMovement(invoiceId);

  const t = readTerms(inv), from = ASSETS[t.source], to = ASSETS[t.destination];
  const want: QuoteWant = {
    swapType: 'EXACT_OUTPUT', slippageTolerance: SLIPPAGE_BPS, originAsset: from.assetId, destinationAsset: to.assetId, amount: t.amount,
    depositType: 'CONFIDENTIAL_INTENTS', refundType: 'CONFIDENTIAL_INTENTS', refundTo: owner, recipientType: 'DESTINATION_CHAIN',
    recipient: t.supplierAddress, confidentiality: 'advanced',
  };
  const res: QuoteResponse = await deps().oneClick.quote({ dry: false, ...want, deadline: new Date(Date.now() + 3600_000).toISOString() }).catch(upstream);
  let q;
  try {
    q = assertQuote(res, want, { minimumOut: BigInt(t.minimum), dry: false, verifySignature: deps().verifySignature });
  } catch (e) {
    throw new AppError(502, 'unsafe_quote', (e as Error).message);
  }
  const id = newId('pay');
  const stored: StoredQuote = { amountIn: q.amountIn, minAmountIn: q.minAmountIn, amountOut: q.amountOut, minAmountOut: q.minAmountOut, withdrawFee: q.withdrawFee ?? null, timeEstimate: q.timeEstimate, confidentiality: 'advanced' };
  const expires = new Date(Math.min(Date.now() + SIGNING_WINDOW_MS, new Date(q.deadline!).getTime()));
  const row = await tx(async (db) => {
    const locked = await lockOwned(db, invoiceId, owner);
    if (locked.commitment !== inv.commitment) throw conflict('The invoice changed. Get a new quote.');
    if (!isPayable(locked.status)) throw conflict('A payment is already in progress');
    await db.query("UPDATE payments SET state = 'abandoned' WHERE invoice_id = $1 AND state IN ('quoted','authorizing')", [invoiceId]);
    const { rows } = await db.query(
      "INSERT INTO payments (id, invoice_id, idempotency_key, state, deposit_address, quote, expires_at) VALUES ($1,$2,$3,'quoted',$4,$5,$6) RETURNING *",
      [id, invoiceId, idempotencyKey, q.depositAddress, sealJson(stored, qctx(id)), expires]);
    await setStatus(db, locked, 'QUOTED', 'business');
    return rows[0] as PaymentRow;
  });
  return paymentView(row);
}

async function lockPayment(db: Parameters<Parameters<typeof tx>[0]>[0], paymentId: string, invoiceId: string) {
  const { rows } = await db.query('SELECT * FROM payments WHERE id = $1 AND invoice_id = $2 FOR UPDATE', [paymentId, invoiceId]);
  if (!rows[0]) throw notFound();
  return rows[0] as PaymentRow;
}

/** Returns the exact text to sign, after checking that it can only make this payment. */
export async function prepareSignature(owner: string, invoiceId: string, paymentId: string) {
  const inv = await getOwned(owner, invoiceId), p = await livePayment(invoiceId);
  if (!p || p.id !== paymentId || !['quoted', 'authorizing'].includes(p.state)) throw conflict('Get a new quote first');
  if (p.expires_at <= new Date()) throw conflict('This quote has expired. Get a new one.');
  const q = readQuote(p), t = readTerms(inv), assetId = ASSETS[t.source].assetId;
  const check = { signer: owner, depositAddress: p.deposit_address, assetId, amountIn: q.amountIn };
  if (!q.payload) {
    const { intent } = await deps().oneClick.generateIntent(owner, p.deposit_address).catch(upstream);
    if (intent?.standard !== 'erc191') throw new AppError(502, 'unsafe_intent', 'Unexpected signing request; nothing was signed');
    q.payload = intent.payload;
  }
  try { assertPaymentPayload(q.payload, check); } catch (e) { throw new AppError(502, 'unsafe_intent', (e as Error).message); }
  await tx(async (db) => {
    const locked = await lockOwned(db, invoiceId, owner), row = await lockPayment(db, paymentId, invoiceId);
    if (!['quoted', 'authorizing'].includes(row.state)) throw conflict('Get a new quote first');
    await db.query("UPDATE payments SET state = 'authorizing', quote = $2 WHERE id = $1", [paymentId, sealJson(q, qctx(paymentId))]);
    await setStatus(db, locked, 'AWAITING_AUTHORIZATION', 'business');
  });
  return { payload: q.payload, check };
}

export async function submitPayment(owner: string, invoiceId: string, paymentId: string, signature: string) {
  await getOwned(owner, invoiceId);
  const encoded = (() => { try { return encodeErc191Signature(signature); } catch (e) { throw new AppError(400, 'bad_signature', (e as Error).message); } })();
  // Recorded as submitted BEFORE the network call: if we crash or time out, the payment counts as possibly live.
  const step = await tx(async (db) => {
    const inv = await lockOwned(db, invoiceId, owner), p = await lockPayment(db, paymentId, invoiceId);
    if (['submitted', 'settled'].includes(p.state)) return null;
    if (p.state !== 'authorizing' || inv.status !== 'AWAITING_AUTHORIZATION') throw conflict('Get a new quote first');
    if (p.expires_at <= new Date() || inv.due_at <= new Date()) throw conflict('This quote has expired. Get a new one.');
    const payload = readQuote(p).payload!;
    const signer = await recoverMessageAddress({ message: payload, signature: signature as Hex }).catch(() => '');
    if (signer.toLowerCase() !== owner) throw new AppError(400, 'bad_signature', 'That signature is not from the signed-in wallet');
    await db.query("UPDATE payments SET state = 'submitted', submitted_at = now() WHERE id = $1", [paymentId]);
    await setStatus(db, inv, 'SOURCE_SUBMITTED', 'business');
    return { payload, depositAddress: p.deposit_address };
  });
  if (!step) return { duplicate: true };
  clock.__qi_next = 0;
  try {
    const { intentHash } = await deps().oneClick.submitIntent(step.payload, encoded);
    await pool().query('UPDATE payments SET intent_hash = $2 WHERE id = $1', [paymentId, intentHash]);
  } catch (e) {
    if (!(e instanceof OneClickError)) throw e;
    if (e.definite && (await releaseRejected(invoiceId, paymentId, step.depositAddress)))
      throw new AppError(422, 'rejected', 'NEAR Intents rejected this payment, usually because the private balance is too low. Nothing was sent.');
    // Otherwise the outcome is unknown. Reconciliation decides; the invoice stays locked.
  }
  return { duplicate: false };
}

/** Unlocks only when the API refused outright and also reports that no funds arrived. */
async function releaseRejected(invoiceId: string, paymentId: string, depositAddress: string) {
  const s = await deps().oneClick.status(depositAddress).catch(() => null);
  if (s?.status !== 'PENDING_DEPOSIT') return false;
  await tx(async (db) => {
    const { rowCount } = await db.query("UPDATE payments SET state = 'abandoned', note = 'Rejected before funds moved' WHERE id = $1 AND state = 'submitted'", [paymentId]);
    if (!rowCount) return;
    // Not a normal transition: nothing moved, so the submission is undone.
    await db.query("UPDATE invoices SET status = 'OPEN', updated_at = now() WHERE id = $1 AND status = 'SOURCE_SUBMITTED'", [invoiceId]);
    await logEvent(db, invoiceId, 'system', 'rejected');
  });
  return true;
}

const PROTOCOL_STATUS: Record<string, Status> = {
  KNOWN_DEPOSIT_TX: 'SOURCE_CONFIRMED', PROCESSING: 'PROCESSING', INCOMPLETE_DEPOSIT: 'REFUND_PENDING', REFUNDED: 'REFUNDED', FAILED: 'FAILED',
};

/** Safe to run repeatedly and concurrently: every write re-reads state under a lock. */
export async function reconcile(invoiceId: string): Promise<void> {
  const { rows } = await pool().query(
    `UPDATE payments SET checked_at = now() WHERE id = (SELECT id FROM payments WHERE invoice_id = $1 AND state IN ('submitted','failed') AND submitted_at IS NOT NULL
      AND (checked_at IS NULL OR checked_at < now() - interval '3 seconds') ORDER BY created_at DESC LIMIT 1) RETURNING *`, [invoiceId]);
  const p = rows[0] as PaymentRow | undefined;
  if (!p) return;
  let s: ExecutionStatus;
  try { s = await deps().oneClick.status(p.deposit_address); } catch { return; }
  const echoed = s.quoteResponse?.quote?.depositAddress;
  if (echoed !== undefined && echoed !== p.deposit_address) return;
  if (s.status === 'SUCCESS') return void (await settle(p, s));
  const target = PROTOCOL_STATUS[s.status];
  if (!target) return;
  if (target === 'FAILED' && p.state === 'failed' && nothingPaid(s) && signatureExpired(p)) return reopenFailed(invoiceId, p.id);
  await tx(async (db) => {
    const inv = (await db.query('SELECT * FROM invoices WHERE id = $1 FOR UPDATE', [invoiceId])).rows[0] as InvoiceRow;
    if (inv.status === target || inv.status === 'SETTLED') return;
    try { await setStatus(db, inv, target, 'system'); } catch { return; } // a late or out-of-order report
    if (target === 'REFUNDED') await db.query("UPDATE payments SET state = 'refunded', note = $2 WHERE id = $1", [p.id, 'Returned to your private balance']);
    if (target === 'FAILED') await db.query("UPDATE payments SET state = 'failed', note = $2 WHERE id = $1", [p.id, 'NEAR Intents reported a failure. We keep checking.']);
  });
}

// `depositedAmount` is ignored on purpose: the live API reports it even when the signer had no balance.
const nothingPaid = (s: ExecutionStatus) => !s.swapDetails.destinationChainTxHashes?.length && !s.swapDetails.intentHashes?.length && !s.swapDetails.amountIn;
/** Once the signed message expires it can no longer execute, so paying again cannot pay twice. An hour covers clock skew. */
function signatureExpired(p: PaymentRow) {
  const deadline = Date.parse((JSON.parse(readQuote(p).payload ?? '{}') as { deadline?: string }).deadline ?? '');
  return Number.isFinite(deadline) && Date.now() > deadline + 3600_000;
}
async function reopenFailed(invoiceId: string, paymentId: string) {
  await tx(async (db) => {
    const { rowCount } = await db.query("UPDATE payments SET state = 'abandoned', note = 'Failed; signature expired' WHERE id = $1 AND state = 'failed'", [paymentId]);
    if (!rowCount) return;
    await db.query("UPDATE invoices SET status = 'OPEN', updated_at = now() WHERE id = $1 AND status = 'FAILED'", [invoiceId]);
    await logEvent(db, invoiceId, 'system', 'reopened');
  });
}

async function settle(p: PaymentRow, s: ExecutionStatus) {
  const inv = (await pool().query('SELECT * FROM invoices WHERE id = $1', [p.invoice_id])).rows[0] as InvoiceRow;
  if (inv.status === 'SETTLED') return;
  const t = readTerms(inv), q = readQuote(p), from = ASSETS[t.source], to = ASSETS[t.destination];
  const hashes = (s.swapDetails.destinationChainTxHashes ?? []).map((h) => h.hash).filter((h) => /^0x[0-9a-fA-F]{64}$/.test(h)).slice(0, 5);
  let result: EvidenceResult = { ok: false, retry: true, reason: 'Waiting for the payout transaction' };
  for (const h of hashes) {
    result = await verifyTransfer(deps().chain(to.chain), h.toLowerCase() as Hex, {
      token: to.contract, recipient: t.supplierAddress, minimum: BigInt(t.minimum), confirmations: CHAINS[to.chain].confirmations, notBefore: new Date((p.submitted_at ?? p.created_at).getTime() - 120_000), // allow clock skew
    }).catch(() => ({ ok: false as const, retry: true, reason: 'The destination network did not respond' }));
    if (result.ok) break;
  }
  if (!result.ok) {
    await tx(async (db) => {
      const locked = (await db.query('SELECT * FROM invoices WHERE id = $1 FOR UPDATE', [inv.id])).rows[0] as InvoiceRow;
      if (['SOURCE_SUBMITTED', 'SOURCE_CONFIRMED'].includes(locked.status)) await setStatus(db, locked, 'PROCESSING', 'system');
      await db.query('UPDATE payments SET note = $2 WHERE id = $1', [p.id, (result as { reason: string }).reason]);
    });
    return;
  }
  const paid = s.swapDetails.amountIn && /^\d+$/.test(s.swapDetails.amountIn) ? s.swapDetails.amountIn : q.amountIn;
  const ref = (a: (typeof ASSETS)[keyof typeof ASSETS]) => ({ symbol: a.symbol, network: CHAINS[a.chain].name, chainId: CHAINS[a.chain].id, contract: a.contract, decimals: a.decimals });
  const evidence = result;
  const receipt: ReceiptBody = receiptBody.parse({
    version: 1, receiptId: newId('rcp'), invoiceId: inv.id, invoiceReference: t.reference, invoiceCommitment: inv.commitment, status: 'SETTLED',
    confidentiality: q.confidentiality, source: ref(from), destination: ref(to), recipient: t.supplierAddress, amountPaid: paid,
    amountReceived: evidence.amount.toString(), minimumRequired: t.minimum, costAboveFaceValue: impliedCost(BigInt(paid), from.decimals, evidence.amount, to.decimals).toString(),
    destinationTxHash: evidence.txHash.toLowerCase(), destinationBlock: evidence.block.toString(), protocolDepositAddress: p.deposit_address,
    protocolIntentHash: p.intent_hash ?? s.swapDetails.intentHashes?.[0] ?? null, settledAt: evidence.timestamp.toISOString(), verifiedAt: new Date().toISOString(),
    verification: { destination: 'Read from the destination chain by RPC', privateLeg: 'Reported by the 1Click API; not publicly verifiable' }, salt: newSalt(),
  });
  const hash = await hashReceipt(receipt);
  try {
    await tx(async (db) => {
      const locked = (await db.query('SELECT * FROM invoices WHERE id = $1 FOR UPDATE', [inv.id])).rows[0] as InvoiceRow;
      if (locked.status === 'SETTLED') return;
      await db.query('INSERT INTO settlements (receipt_id, invoice_id, payment_id, receipt, receipt_hash, destination_ref, verified_at) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [receipt.receiptId, inv.id, p.id, sealJson(receipt, `receipt:${receipt.receiptId}`), hash, blindIndex(`${to.chain}:${receipt.destinationTxHash}`), receipt.verifiedAt]);
      await db.query("UPDATE payments SET state = 'settled', note = NULL WHERE id = $1", [p.id]);
      await setStatus(db, locked, 'SETTLED', 'system', { settlementEvidence: { verified: true, txHash: evidence.txHash } });
    });
  } catch (e) {
    if ((e as { constraint?: string }).constraint === 'settlements_destination_ref_key')
      return void (await pool().query('UPDATE payments SET note = $2 WHERE id = $1', [p.id, 'That payout already settled another invoice']));
    throw e;
  }
}

export async function reconcileAll() {
  const { rows } = await pool().query("SELECT invoice_id, bool_or(state = 'submitted') AS live FROM payments WHERE state = 'submitted' OR (state = 'failed' AND submitted_at > now() - interval '7 days') GROUP BY invoice_id");
  for (const r of rows) await reconcile(r.invoice_id).catch(() => {});
  return rows.some((r) => r.live as boolean);
}
// On globalThis because the background timer and the API routes are separate bundles.
const clock = globalThis as { __qi_next?: number };
/** Checks every 20 seconds while a payment is live, otherwise every 15 minutes so an idle database can sleep. */
export async function backgroundTick() {
  if (Date.now() < (clock.__qi_next ?? 0)) return;
  clock.__qi_next = Infinity; // no overlapping runs; a submission resets it to 0
  let next = 20_000;
  try { if (!(await reconcileAll())) next = 15 * 60_000; } finally { if (clock.__qi_next === Infinity) clock.__qi_next = Date.now() + next; }
}
