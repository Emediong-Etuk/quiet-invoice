import { ASSETS, type AssetKey } from '@/lib/assets';
import { canonicalize, sha256Hex, type Json } from '@/lib/canonical';
import { parseAmount } from '@/lib/money';
import { invoiceInput, type InvoiceInput } from '@/lib/schema';
import { assertTransition, isCancellable, isEditable, type Status, type TransitionContext } from '@/lib/state';
import { newId, newSalt, open, openJson, seal, sealJson } from './crypto';
import { pool, tx, type Db } from './db';
import { badRequest, conflict, notFound } from './errors';

export interface Terms {
  reference: string; supplierName: string; supplierAddress: `0x${string}`; source: AssetKey; destination: AssetKey;
  /** Base units of the destination asset. */
  amount: string; minimum: string; dueAt: string; description: string; salt: string;
}
export interface InvoiceRow { id: string; owner: string; status: Status; terms: Buffer; commitment: string; due_at: Date; supplier_confirmed_at: Date | null; created_at: Date; updated_at: Date }

const ctx = (id: string) => `invoice:${id}`;
export const readTerms = (r: Pick<InvoiceRow, 'id' | 'terms'>) => openJson<Terms>(r.terms, ctx(r.id));

function toTerms(i: InvoiceInput): Terms {
  const d = ASSETS[i.destination].decimals;
  return { ...i, amount: parseAmount(i.amount, d).toString(), minimum: parseAmount(i.minimum, d).toString(), dueAt: new Date(i.dueAt).toISOString(), salt: newSalt() };
}
/** Salted, so the commitment reveals nothing even for a guessable invoice. */
const commit = (t: Terms) => sha256Hex(canonicalize(t as unknown as Json));

export async function logEvent(db: Db, invoiceId: string, actor: string, kind: string, detail?: string) {
  await db.query('INSERT INTO events (invoice_id, actor, kind, detail) VALUES ($1,$2,$3,$4)', [invoiceId, actor, kind, detail ?? null]);
}
/** Locks the invoice. A wrong owner looks the same as a missing invoice. */
export async function lockOwned(db: Db, id: string, owner: string): Promise<InvoiceRow> {
  const { rows } = await db.query('SELECT * FROM invoices WHERE id = $1 AND owner = $2 FOR UPDATE', [id, owner]);
  if (!rows[0]) throw notFound();
  return rows[0] as InvoiceRow;
}
export async function setStatus(db: Db, inv: InvoiceRow, to: Status, actor: string, context: TransitionContext = {}) {
  if (inv.status === to) return;
  assertTransition(inv.status, to, context);
  await db.query('UPDATE invoices SET status = $2, updated_at = now() WHERE id = $1', [inv.id, to]);
  await logEvent(db, inv.id, actor, 'status', to);
  inv.status = to;
}

export async function createInvoice(owner: string, raw: unknown, draft = false) {
  const terms = toTerms(invoiceInput.parse(raw)), id = newId('inv');
  await tx(async (db) => {
    await db.query('INSERT INTO invoices (id, owner, status, terms, commitment, due_at) VALUES ($1,$2,$3,$4,$5,$6)',
      [id, owner, draft ? 'DRAFT' : 'OPEN', sealJson(terms, ctx(id)), await commit(terms), terms.dueAt]);
    await logEvent(db, id, 'business', 'created');
  });
  return { id };
}
export async function updateInvoice(owner: string, id: string, raw: unknown) {
  const terms = toTerms(invoiceInput.parse(raw));
  await tx(async (db) => {
    const inv = await lockOwned(db, id, owner);
    if (!isEditable(inv.status)) throw conflict('These terms are locked because payment has started');
    if (inv.status !== 'DRAFT') await setStatus(db, inv, 'OPEN', 'business');
    // New terms need a new confirmation from the supplier.
    await db.query('UPDATE invoices SET terms = $2, commitment = $3, due_at = $4, supplier_confirmed_at = NULL, updated_at = now() WHERE id = $1',
      [id, sealJson(terms, ctx(id)), await commit(terms), terms.dueAt]);
    await logEvent(db, id, 'business', 'edited');
  });
}
export async function finalizeDraft(owner: string, id: string) {
  await tx(async (db) => {
    const inv = await lockOwned(db, id, owner);
    if (inv.status !== 'DRAFT') throw conflict('This invoice is not a draft');
    await setStatus(db, inv, 'OPEN', 'business');
  });
}
export async function cancelInvoice(owner: string, id: string) {
  await tx(async (db) => {
    const inv = await lockOwned(db, id, owner);
    if (!isCancellable(inv.status)) throw conflict('This invoice can no longer be cancelled');
    await db.query("UPDATE payments SET state = 'abandoned' WHERE invoice_id = $1 AND state IN ('quoted','authorizing')", [id]);
    await setStatus(db, inv, 'CANCELLED', 'business');
  });
}
/** Overdue invoices expire only if no payment was ever submitted for them. */
export async function expireOverdue(db: Db = pool()) {
  const { rows } = await db.query(
    "UPDATE invoices SET status = 'EXPIRED', updated_at = now() WHERE due_at < now() AND status IN ('OPEN','QUOTED','AWAITING_AUTHORIZATION') RETURNING id");
  for (const r of rows) {
    await db.query("UPDATE payments SET state = 'abandoned' WHERE invoice_id = $1 AND state IN ('quoted','authorizing')", [r.id]);
    await logEvent(db, r.id, 'system', 'status', 'EXPIRED');
  }
}

export type InvoiceView = ReturnType<typeof view>;
export function view(r: InvoiceRow) {
  const { salt: _salt, ...terms } = readTerms(r);
  return { id: r.id, status: r.status, ...terms, commitment: r.commitment, supplierConfirmedAt: r.supplier_confirmed_at?.toISOString() ?? null, createdAt: r.created_at.toISOString(), updatedAt: r.updated_at.toISOString() };
}
export async function listInvoices(owner: string) {
  await expireOverdue();
  const { rows } = await pool().query('SELECT * FROM invoices WHERE owner = $1 ORDER BY created_at DESC LIMIT 500', [owner]);
  return (rows as InvoiceRow[]).map(view);
}
export async function getOwned(owner: string, id: string) {
  await expireOverdue();
  const { rows } = await pool().query('SELECT * FROM invoices WHERE id = $1 AND owner = $2', [id, owner]);
  if (!rows[0]) throw notFound();
  return rows[0] as InvoiceRow;
}
export async function eventsFor(id: string, limit = 100) {
  const { rows } = await pool().query('SELECT actor, kind, detail, at FROM events WHERE invoice_id = $1 ORDER BY id DESC LIMIT $2', [id, limit]);
  return rows.map((e) => ({ actor: e.actor as string, kind: e.kind as string, detail: e.detail as string | null, at: (e.at as Date).toISOString() }));
}

const MAGIC: [string, number[]][] = [['application/pdf', [0x25, 0x50, 0x44, 0x46, 0x2d]], ['image/png', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]], ['image/jpeg', [0xff, 0xd8, 0xff]]];
export const MAX_DOCUMENT = 2 * 1024 * 1024;
/** Type comes from the bytes, never from the browser's claim. */
export function sniff(b: Uint8Array) { return MAGIC.find(([, m]) => m.every((x, i) => b[i] === x))?.[0] ?? null; }
export async function saveDocument(owner: string, id: string, name: string, data: Buffer) {
  if (data.length > MAX_DOCUMENT) throw badRequest('Files can be up to 2 MB');
  const mime = sniff(data);
  if (!mime) throw badRequest('Attach a PDF, PNG or JPEG');
  await tx(async (db) => {
    const inv = await lockOwned(db, id, owner);
    if (!isEditable(inv.status)) throw conflict('These terms are locked because payment has started');
    await db.query('INSERT INTO documents (invoice_id, mime, name, body) VALUES ($1,$2,$3,$4) ON CONFLICT (invoice_id) DO UPDATE SET mime = $2, name = $3, body = $4',
      [id, mime, seal(name.replace(/[^\w. -]/g, '_').slice(0, 100) || 'document', `docname:${id}`), seal(data, `doc:${id}`)]);
    await logEvent(db, id, 'business', 'document');
  });
}
export async function documentInfo(id: string) {
  const { rows } = await pool().query('SELECT mime, name FROM documents WHERE invoice_id = $1', [id]);
  return rows[0] ? { mime: rows[0].mime as string, name: open(rows[0].name, `docname:${id}`).toString() } : null;
}
export async function readDocument(id: string) {
  const { rows } = await pool().query('SELECT body FROM documents WHERE invoice_id = $1', [id]);
  const info = await documentInfo(id);
  if (!rows[0] || !info) throw notFound();
  return { ...info, body: open(rows[0].body, `doc:${id}`) };
}
