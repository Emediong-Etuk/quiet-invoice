/** MOCKED NEAR Intents and chain reads, real PostgreSQL. See tests/helpers.ts. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ASSETS } from '@/lib/assets';
import { checkReceiptFile } from '@/lib/receipt';
import { pool } from '@/server/db';
import { OneClickError } from '@/server/deps';
import { cancelInvoice, createInvoice, expireOverdue, listInvoices, updateInvoice } from '@/server/invoices';
import { backgroundTick, livePayment, prepareSignature, reconcile, requestQuote, submitPayment } from '@/server/payments';
import { publicVerification, publishedEvidence, receiptFor, setPublished } from '@/server/settlements';
import { listTopups, quoteTopup, submitTopup } from '@/server/topups';
import { check, hash, invoice, mockWorld, statusOf, toAuthorizing, toSubmitted, wallet } from '../helpers';

let w: ReturnType<typeof mockWorld>;
beforeEach(() => { w = mockWorld(); });
afterEach(() => { vi.useRealTimers(); });

describe('settlement', () => {
  it('settles only after the payout is on the destination chain', async () => {
    const s = await toSubmitted();
    expect(await statusOf(s.id)).toBe('SOURCE_SUBMITTED');
    w.report(s.deposit, 'KNOWN_DEPOSIT_TX'); expect(await check(s.id)).toBe('SOURCE_CONFIRMED');
    w.report(s.deposit, 'PROCESSING'); expect(await check(s.id)).toBe('PROCESSING');
    w.report(s.deposit, 'SUCCESS'); expect(await check(s.id)).toBe('PROCESSING');
    w.report(s.deposit, 'SUCCESS', [hash()]); expect(await check(s.id)).toBe('PROCESSING');
    w.report(s.deposit, 'SUCCESS', [w.transfer()]); expect(await check(s.id)).toBe('SETTLED');
    const r = (await receiptFor(s.id))!;
    expect(r.receipt.amountReceived).toBe('5000000'); expect(r.receipt.amountPaid).toBe('5010000000000000000');
    expect((await checkReceiptFile(r)).ok).toBe(true);
  });
  it.each([
    ['another recipient', { to: '0x3333333333333333333333333333333333333333' as const }], ['another token', { token: '0x4444444444444444444444444444444444444444' as const }],
    ['too little', { value: 4_899_999n }], ['a reverted transaction', { status: 'reverted' }], ['too few confirmations', { block: 995n }],
  ])('does not settle on %s, even if the API says success', async (_n, t) => {
    const s = await toSubmitted(); w.report(s.deposit, 'SUCCESS', [w.transfer(t)]);
    expect(await check(s.id)).toBe('PROCESSING'); expect(await receiptFor(s.id)).toBeNull();
  });
  it('does not accept an older payment as evidence', async () => {
    const s = await toSubmitted(); w.blockTime = () => BigInt(Math.floor(Date.now() / 1000) - 3600);
    w.report(s.deposit, 'SUCCESS', [w.transfer()]); expect(await check(s.id)).toBe('PROCESSING');
  });
  it('does not let one payout settle two invoices', async () => {
    const a = await toSubmitted(), b = await toSubmitted(), t = w.transfer();
    w.report(a.deposit, 'SUCCESS', [t]); w.report(b.deposit, 'SUCCESS', [t]);
    expect(await check(a.id)).toBe('SETTLED'); expect(await check(b.id)).toBe('SOURCE_SUBMITTED'); expect(await receiptFor(b.id)).toBeNull();
    expect((await livePayment(b.id))!.note).toMatch(/another invoice/);
  });
  it('handles duplicate and concurrent status reports once', async () => {
    const s = await toSubmitted(); w.report(s.deposit, 'SUCCESS', [w.transfer()]);
    await Promise.all(Array.from({ length: 8 }, () => check(s.id)));
    const n = await pool().query("SELECT count(*)::int n FROM settlements WHERE invoice_id = $1", [s.id]), e = await pool().query("SELECT count(*)::int n FROM events WHERE invoice_id = $1 AND detail = 'SETTLED'", [s.id]);
    expect([n.rows[0].n, e.rows[0].n]).toEqual([1, 1]);
    w.report(s.deposit, 'FAILED'); expect(await check(s.id)).toBe('SETTLED');
  });
  it('recovers a late payout after a reported failure', async () => {
    const s = await toSubmitted(); w.report(s.deposit, 'FAILED'); expect(await check(s.id)).toBe('FAILED');
    await expect(requestQuote(s.me.address, s.id, crypto.randomUUID())).rejects.toThrow();
    w.report(s.deposit, 'SUCCESS', [w.transfer()]); expect(await check(s.id)).toBe('SETTLED');
  });
  it('reopens a failed payment only after its signature has expired and nothing was paid', async () => {
    const past = (h: number) => (p: Record<string, unknown>) => ({ ...p, deadline: new Date(Date.now() + h * 3600_000).toISOString() });
    w.mutatePayload = past(1); const s = await toSubmitted(); w.report(s.deposit, 'FAILED'); await check(s.id); expect(await check(s.id)).toBe('FAILED');
    vi.useFakeTimers({ now: Date.now() + 90 * 60_000, toFake: ['Date'] }); expect(await check(s.id)).toBe('FAILED');
    vi.setSystemTime(Date.now() + 60 * 60_000);
    w.report(s.deposit, 'FAILED', [hash()]); expect(await check(s.id)).toBe('FAILED');
    w.report(s.deposit, 'FAILED'); w.statuses.get(s.deposit)!.swapDetails.amountIn = null; expect(await check(s.id)).toBe('OPEN');
    expect(await requestQuote(s.me.address, s.id, crypto.randomUUID())).toBeTruthy();
  });
  it('records a refund, never a settlement, then allows a new payment', async () => {
    const s = await toSubmitted(); w.report(s.deposit, 'INCOMPLETE_DEPOSIT'); expect(await check(s.id)).toBe('REFUND_PENDING');
    w.report(s.deposit, 'REFUNDED'); expect(await check(s.id)).toBe('REFUNDED'); expect(await receiptFor(s.id)).toBeNull();
    await updateInvoice(s.me.address, s.id, invoice()); expect(await requestQuote(s.me.address, s.id, crypto.randomUUID())).toBeTruthy();
  });
  it('ignores a status that names a different payment', async () => {
    const s = await toSubmitted(); w.report(s.deposit, 'SUCCESS', [w.transfer()]); w.statuses.get(s.deposit)!.quoteResponse!.quote!.depositAddress = 'other';
    expect(await check(s.id)).toBe('SOURCE_SUBMITTED');
  });
});
describe('double payment', () => {
  it('returns the same quote for the same key', async () => {
    const me = wallet(), { id } = await createInvoice(me.address, invoice()), k = crypto.randomUUID();
    const a = await requestQuote(me.address, id, k), b = await requestQuote(me.address, id, k);
    expect(a!.id).toBe(b!.id); expect(w.calls.quote).toBe(1);
  });
  it('submits once when clicked many times', async () => {
    const s = await toAuthorizing();
    await Promise.all(Array.from({ length: 6 }, () => submitPayment(s.me.address, s.id, s.paymentId, s.signature)));
    expect(w.calls.submit).toBe(1);
  });
  it('blocks a second quote, edit and cancel while money may be moving', async () => {
    const s = await toSubmitted();
    await expect(requestQuote(s.me.address, s.id, crypto.randomUUID())).rejects.toThrow(/in progress/);
    await expect(updateInvoice(s.me.address, s.id, invoice())).rejects.toThrow(/locked/);
    await expect(cancelInvoice(s.me.address, s.id)).rejects.toThrow();
  });
  it('stays locked when the submission outcome is unknown', async () => {
    const s = await toAuthorizing(); w.submitError = new OneClickError(0, false);
    await submitPayment(s.me.address, s.id, s.paymentId, s.signature);
    expect(await statusOf(s.id)).toBe('SOURCE_SUBMITTED');
    await expect(requestQuote(s.me.address, s.id, crypto.randomUUID())).rejects.toThrow(/in progress/);
  });
  it('unlocks after a definite rejection with no funds received', async () => {
    const s = await toAuthorizing(); w.submitError = new OneClickError(400, true);
    await expect(submitPayment(s.me.address, s.id, s.paymentId, s.signature)).rejects.toThrow(/rejected/);
    expect(await statusOf(s.id)).toBe('OPEN');
    const d = (await pool().query('SELECT deposit_address d FROM payments WHERE id = $1', [s.paymentId])).rows[0].d;
    w.report(d, 'PROCESSING'); await expect(requestQuote(s.me.address, s.id, crypto.randomUUID())).rejects.toThrow(/may still complete/);
  });
  it('has a database constraint against two live payments', async () => {
    const s = await toSubmitted();
    await expect(pool().query("INSERT INTO payments (id, invoice_id, idempotency_key, state, deposit_address, quote, expires_at) VALUES ('x'||random(),$1,'z','quoted','q'||random(),'',now())", [s.id])).rejects.toThrow(/one_live_payment/);
  });
});
describe('expiry', () => {
  it('refuses an expired quote', async () => {
    const s = await toAuthorizing(); await pool().query("UPDATE payments SET expires_at = now() - interval '1 second' WHERE id = $1", [s.paymentId]);
    await expect(submitPayment(s.me.address, s.id, s.paymentId, s.signature)).rejects.toThrow(/expired/); expect(w.calls.submit).toBe(0);
  });
  it('expires unpaid overdue invoices but not payments in flight', async () => {
    const a = await toAuthorizing(), b = await toSubmitted();
    await pool().query("UPDATE invoices SET due_at = now() - interval '1 minute' WHERE id = ANY($1)", [[a.id, b.id]]);
    await expireOverdue(); expect([await statusOf(a.id), await statusOf(b.id)]).toEqual(['EXPIRED', 'SOURCE_SUBMITTED']);
    await expect(prepareSignature(a.me.address, a.id, a.paymentId)).rejects.toThrow();
  });
});
describe('background checks', () => {
  it('rest while idle, and resume as soon as a payment is submitted', async () => {
    const g = globalThis as { __qi_next?: number };
    await pool().query("UPDATE payments SET state = 'abandoned' WHERE state IN ('submitted', 'failed')");
    g.__qi_next = 0; await backgroundTick(); expect(g.__qi_next - Date.now()).toBeGreaterThan(600_000);
    const s = await toSubmitted(); expect(g.__qi_next).toBe(0);
    w.report(s.deposit, 'SUCCESS', [w.transfer()]); await backgroundTick();
    expect(await statusOf(s.id)).toBe('SETTLED'); expect(g.__qi_next - Date.now()).toBeLessThan(21_000);
  });
});
describe('drafts, listing, evidence and top-ups', () => {
  it('derives the dashboard from stored invoices', async () => {
    const me = wallet(); expect(await listInvoices(me.address)).toEqual([]);
    await createInvoice(me.address, invoice()); await createInvoice(me.address, invoice(), true);
    expect((await listInvoices(me.address)).map((i) => i.status).sort()).toEqual(['DRAFT', 'OPEN']);
  });
  it('re-checks evidence publicly and hides the transaction until published', async () => {
    const s = await toSubmitted(), t = w.transfer(); w.report(s.deposit, 'SUCCESS', [t]); await check(s.id);
    const rid = (await receiptFor(s.id))!.receipt.receiptId;
    expect(await publicVerification(rid)).toMatchObject({ integrity: true, settlement: 'confirmed', transaction: null });
    expect(JSON.stringify(await publishedEvidence())).not.toContain(t);
    await setPublished(s.me.address, s.id, true); expect((await publicVerification(rid)).transaction).toEqual({ chain: 'base', hash: t });
    w.receipts.delete(t); expect((await publicVerification(rid)).settlement).toBe('not_confirmed');
  });
  it('tracks a top-up to credited', async () => {
    const me = wallet(); w.mutateQuote = (q) => ({ ...q, quote: { ...q.quote, amountIn: '5000000000000000000', depositAddress: `0x${hash().slice(2, 42)}` } });
    const top = await quoteTopup(me.address, { asset: 'usdt-bsc', amount: '5' }), h = w.transfer({ token: ASSETS['usdt-bsc'].contract, to: top.depositAddress, value: 5n * 10n ** 18n });
    await submitTopup(me.address, top.id, { txHash: h }); expect((await listTopups(me.address))[0]!.status).toBe('submitted');
    await expect(submitTopup(wallet().address, top.id, { txHash: hash() })).rejects.toThrow();
    w.report(top.depositAddress, 'SUCCESS'); expect((await listTopups(me.address))[0]!.status).toBe('credited');
  });
  it('finds a top-up that was sent but never reported by the browser', async () => {
    const me = wallet(); w.mutateQuote = (q) => ({ ...q, quote: { ...q.quote, amountIn: '5000000000000000000', depositAddress: `0x${hash().slice(2, 42)}` } });
    const top = await quoteTopup(me.address, { asset: 'usdt-bsc', amount: '5' }); w.report(top.depositAddress, 'PENDING_DEPOSIT'); expect((await listTopups(me.address))[0]!.status).toBe('quoted');
    w.report(top.depositAddress, 'PROCESSING'); expect((await listTopups(me.address))[0]!.status).toBe('submitted');
    w.report(top.depositAddress, 'SUCCESS'); expect((await listTopups(me.address))[0]!.status).toBe('credited');
  });
  it('does nothing when there is nothing to reconcile', async () => { const me = wallet(), { id } = await createInvoice(me.address, invoice()); await reconcile(id); expect(await livePayment(id)).toBeNull(); });
});
