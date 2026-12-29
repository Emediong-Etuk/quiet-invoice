import { z } from 'zod';
import { evmAddress } from '@/lib/schema';
import { hashToken, newId, newToken, open, seal } from './crypto';
import { pool, tx } from './db';
import { badRequest, conflict, notFound } from './errors';
import { documentInfo, eventsFor, expireOverdue, getOwned, lockOwned, logEvent, view, type InvoiceRow } from './invoices';
import { livePayment, paymentView } from './payments';
import { receiptFor } from './settlements';

const days = z.number().int().min(1).max(90);

// --- Supplier links: the secret travels in the URL fragment, which browsers never send to servers.
export async function createLink(owner: string, invoiceId: string, raw: unknown) {
  const { expiresInDays } = z.object({ expiresInDays: days.default(30) }).parse(raw);
  const token = newToken(), id = newId('lnk'), expiresAt = new Date(Date.now() + expiresInDays * 86400_000);
  await tx(async (db) => {
    const inv = await lockOwned(db, invoiceId, owner);
    if (inv.status === 'DRAFT') throw conflict('Finish the draft before sharing it');
    await db.query('INSERT INTO supplier_links (id, invoice_id, token_hash, expires_at) VALUES ($1,$2,$3,$4)', [id, invoiceId, hashToken(token), expiresAt]);
    await logEvent(db, invoiceId, 'business', 'link_created');
  });
  return { id, path: `/s#${token}`, expiresAt: expiresAt.toISOString() };
}
export async function listLinks(owner: string, invoiceId: string) {
  await getOwned(owner, invoiceId);
  const { rows } = await pool().query('SELECT id, expires_at, revoked_at, created_at FROM supplier_links WHERE invoice_id = $1 ORDER BY created_at DESC', [invoiceId]);
  return rows.map((r) => ({ id: r.id as string, expiresAt: r.expires_at.toISOString() as string, createdAt: r.created_at.toISOString() as string, active: !r.revoked_at && r.expires_at > new Date() }));
}
export async function revokeLink(owner: string, invoiceId: string, linkId: string) {
  await getOwned(owner, invoiceId);
  const { rowCount } = await pool().query('UPDATE supplier_links SET revoked_at = now() WHERE id = $1 AND invoice_id = $2 AND revoked_at IS NULL', [linkId, invoiceId]);
  if (!rowCount) throw notFound();
  await logEvent(pool(), invoiceId, 'business', 'link_revoked');
}
export async function supplierInvoice(token: string | null): Promise<InvoiceRow> {
  if (!token || token.length > 100) throw notFound();
  await expireOverdue();
  const { rows } = await pool().query(
    'SELECT i.* FROM invoices i JOIN supplier_links l ON l.invoice_id = i.id WHERE l.token_hash = $1 AND l.revoked_at IS NULL AND l.expires_at > now()', [hashToken(token)]);
  if (!rows[0]) throw notFound();
  return rows[0] as InvoiceRow;
}
export async function supplierView(row: InvoiceRow) {
  const v = view(row), settled = await receiptFor(row.id);
  // The supplier does not need the payer's wallet, funding asset or quote.
  return {
    id: v.id, status: v.status, reference: v.reference, supplierName: v.supplierName, supplierAddress: v.supplierAddress, destination: v.destination,
    amount: v.amount, minimum: v.minimum, dueAt: v.dueAt, description: v.description, supplierConfirmedAt: v.supplierConfirmedAt, commitment: v.commitment,
    document: await documentInfo(row.id), settlement: settled && { receipt: settled.receipt, hash: settled.hash },
  };
}
export async function supplierConfirm(row: InvoiceRow, commitment: string) {
  // Bound to the terms on screen: if the business edits them meanwhile, this fails.
  const { rowCount } = await pool().query(
    "UPDATE invoices SET supplier_confirmed_at = now() WHERE id = $1 AND supplier_confirmed_at IS NULL AND status IN ('OPEN','QUOTED','AWAITING_AUTHORIZATION') AND commitment = $2", [row.id, commitment]);
  if (!rowCount) throw conflict('These details were already confirmed or have changed. Refresh the page.');
  await logEvent(pool(), row.id, 'supplier', 'confirmed');
}

// --- Auditor grants: one invoice, one wallet, one level, an end date.
const grantInput = z.object({ auditor: evmAddress, label: z.string().trim().min(1, 'Name the auditor').max(80), level: z.enum(['summary', 'full']), expiresInDays: days });
export async function createGrant(owner: string, invoiceId: string, raw: unknown) {
  const g = grantInput.parse(raw), id = newId('grt'), auditor = g.auditor.toLowerCase();
  if (auditor === owner) throw badRequest('Use a different wallet for the auditor');
  await tx(async (db) => {
    await lockOwned(db, invoiceId, owner);
    await db.query('UPDATE grants SET revoked_at = now() WHERE invoice_id = $1 AND auditor = $2 AND revoked_at IS NULL', [invoiceId, auditor]);
    await db.query('INSERT INTO grants (id, invoice_id, auditor, label, level, expires_at) VALUES ($1,$2,$3,$4,$5,$6)',
      [id, invoiceId, auditor, seal(g.label, `grant:${id}`), g.level, new Date(Date.now() + g.expiresInDays * 86400_000)]);
    await logEvent(db, invoiceId, 'business', 'grant_created', id);
  });
  return { id };
}
export async function listGrants(owner: string, invoiceId: string) {
  await getOwned(owner, invoiceId);
  const { rows } = await pool().query('SELECT * FROM grants WHERE invoice_id = $1 ORDER BY created_at DESC', [invoiceId]);
  return rows.map((r) => ({
    id: r.id as string, auditor: r.auditor as string, label: open(r.label, `grant:${r.id}`).toString(), level: r.level as 'summary' | 'full',
    expiresAt: r.expires_at.toISOString() as string, active: !r.revoked_at && r.expires_at > new Date(), revoked: Boolean(r.revoked_at),
  }));
}
export async function revokeGrant(owner: string, invoiceId: string, grantId: string) {
  await getOwned(owner, invoiceId);
  const { rowCount } = await pool().query('UPDATE grants SET revoked_at = now() WHERE id = $1 AND invoice_id = $2 AND revoked_at IS NULL', [grantId, invoiceId]);
  if (!rowCount) throw notFound();
  await logEvent(pool(), invoiceId, 'business', 'grant_revoked', grantId);
}
const LIVE = 'g.auditor = $1 AND g.revoked_at IS NULL AND g.expires_at > now()';
export async function auditorList(auditor: string) {
  const { rows } = await pool().query(`SELECT i.*, g.level, g.expires_at AS grant_expires FROM invoices i JOIN grants g ON g.invoice_id = i.id WHERE ${LIVE} ORDER BY i.created_at DESC`, [auditor]);
  return rows.map((r) => { const v = view(r as InvoiceRow); return { id: v.id, reference: v.reference, status: v.status, level: r.level as string, expiresAt: r.grant_expires.toISOString() as string }; });
}
export async function auditorInvoice(auditor: string, invoiceId: string) {
  const { rows } = await pool().query(`SELECT i.*, g.id AS grant_id, g.level, g.expires_at AS grant_expires FROM invoices i JOIN grants g ON g.invoice_id = i.id WHERE ${LIVE} AND i.id = $2`, [auditor, invoiceId]);
  const r = rows[0];
  if (!r) throw notFound();
  await logEvent(pool(), invoiceId, 'auditor', 'viewed', r.grant_id);
  const v = view(r as InvoiceRow), settled = await receiptFor(invoiceId);
  const base = { id: v.id, level: r.level as 'summary' | 'full', accessUntil: r.grant_expires.toISOString() as string, reference: v.reference, status: v.status, destination: v.destination, amount: v.amount, minimum: v.minimum, dueAt: v.dueAt, commitment: v.commitment };
  // Summary leaves out the supplier and anything that leads to them, including the payout transaction.
  if (r.level === 'summary') return { ...base, settlement: settled && { hash: settled.hash, receiptId: settled.receipt.receiptId, amountReceived: settled.receipt.amountReceived, settledAt: settled.receipt.settledAt }, full: null };
  return {
    ...base, settlement: settled && { hash: settled.hash, receiptId: settled.receipt.receiptId, amountReceived: settled.receipt.amountReceived, settledAt: settled.receipt.settledAt },
    full: { supplierName: v.supplierName, supplierAddress: v.supplierAddress, source: v.source, description: v.description, receipt: settled && { receipt: settled.receipt, hash: settled.hash }, document: await documentInfo(invoiceId) },
  };
}

export async function businessDetail(owner: string, id: string) {
  const row = await getOwned(owner, id);
  const [payment, settlement, document, events] = await Promise.all([livePayment(id), receiptFor(id), documentInfo(id), eventsFor(id)]);
  return { invoice: view(row), payment: paymentView(payment), settlement, document, events };
}
