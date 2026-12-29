/** MOCKED NEAR Intents and chain reads, real PostgreSQL and real route wrapper. */
import { beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { auditorInvoice, auditorList, createGrant, createLink, listGrants, revokeGrant, revokeLink, supplierConfirm, supplierInvoice, supplierView } from '@/server/access';
import { addressForToken, createChallenge, createSession } from '@/server/auth';
import { open, seal } from '@/server/crypto';
import { pool } from '@/server/db';
import { body, route } from '@/server/http';
import { cancelInvoice, createInvoice, getOwned, readDocument, saveDocument, updateInvoice } from '@/server/invoices';
import { prepareSignature, requestQuote, submitPayment } from '@/server/payments';
import { receiptFor, setPublished } from '@/server/settlements';
import { check, invoice, mockWorld, statusOf, toAuthorizing, toSubmitted, wallet } from '../helpers';

let w: ReturnType<typeof mockWorld>;
beforeEach(() => { w = mockWorld(); });
const settled = async () => { const s = await toSubmitted(); w.report(s.deposit, 'SUCCESS', [w.transfer()]); await check(s.id); return s; };
const token = (path: string) => path.split('#')[1]!;

describe('sign-in', () => {
  it('works once per challenge', async () => {
    const { a, address } = wallet(), c = await createChallenge(a.address), sig = await a.signMessage({ message: c.message });
    const s = await createSession(c.nonce, sig); expect(await addressForToken(s.token)).toBe(address);
    await expect(createSession(c.nonce, sig)).rejects.toThrow();
  });
  it('rejects another wallet, junk and expired challenges', async () => {
    const { a } = wallet(), other = wallet();
    let c = await createChallenge(a.address); await expect(createSession(c.nonce, await other.a.signMessage({ message: c.message }))).rejects.toThrow();
    c = await createChallenge(a.address); await expect(createSession(c.nonce, '0x00')).rejects.toThrow();
    c = await createChallenge(a.address); await pool().query("UPDATE nonces SET expires_at = now() - interval '1s' WHERE nonce = $1", [c.nonce]);
    await expect(createSession(c.nonce, await a.signMessage({ message: c.message }))).rejects.toThrow();
  });
  it('stores only a hash of the session token and honours expiry', async () => {
    const { a } = wallet(), c = await createChallenge(a.address), s = await createSession(c.nonce, await a.signMessage({ message: c.message }));
    expect((await pool().query('SELECT 1 FROM sessions WHERE token_hash = $1', [s.token])).rowCount).toBe(0);
    await pool().query("UPDATE sessions SET expires_at = now() - interval '1s' WHERE address = $1", [s.address]);
    expect(await addressForToken(s.token)).toBeNull(); expect(await addressForToken("' OR 1=1 --")).toBeNull();
  });
});
describe('access control', () => {
  it('hides every business action from other wallets', async () => {
    const s = await toAuthorizing(), x = wallet().address;
    for (const f of [() => getOwned(x, s.id), () => updateInvoice(x, s.id, invoice()), () => cancelInvoice(x, s.id), () => requestQuote(x, s.id, crypto.randomUUID()), () => prepareSignature(x, s.id, s.paymentId),
      () => submitPayment(x, s.id, s.paymentId, s.signature), () => createLink(x, s.id, {}), () => listGrants(x, s.id), () => setPublished(x, s.id, true), () => saveDocument(x, s.id, 'a.pdf', Buffer.from('%PDF-1')),
      () => createGrant(x, s.id, { auditor: wallet().a.address, label: 'me', level: 'full', expiresInDays: 1 })]) await expect(f()).rejects.toMatchObject({ status: 404 });
  });
  it('limits supplier links to one invoice, and to their lifetime', async () => {
    const me = wallet(), { id } = await createInvoice(me.address, invoice()), l = await createLink(me.address, id, { expiresInDays: 1 }), t = token(l.path);
    const row = await supplierInvoice(t); expect(row.id).toBe(id);
    expect(JSON.stringify(await supplierView(row))).not.toContain(me.address);
    await expect(supplierInvoice('guess')).rejects.toMatchObject({ status: 404 });
    await pool().query("UPDATE supplier_links SET expires_at = now() - interval '1s' WHERE id = $1", [l.id]); await expect(supplierInvoice(t)).rejects.toThrow();
    const l2 = await createLink(me.address, id, {}); await revokeLink(me.address, id, l2.id); await expect(supplierInvoice(token(l2.path))).rejects.toThrow();
  });
  it('voids a supplier confirmation when terms change', async () => {
    const me = wallet(), { id } = await createInvoice(me.address, invoice()), t = token((await createLink(me.address, id, {})).path);
    const seen = await supplierInvoice(t); await updateInvoice(me.address, id, invoice({ amount: '4.95' }));
    await expect(supplierConfirm(await supplierInvoice(t), seen.commitment)).rejects.toThrow();
    const now = await supplierInvoice(t); await supplierConfirm(now, now.commitment); expect((await supplierInvoice(t)).supplier_confirmed_at).toBeTruthy();
    await updateInvoice(me.address, id, invoice()); expect((await supplierInvoice(t)).supplier_confirmed_at).toBeNull();
  });
  it('gives an auditor only the invoice and level granted', async () => {
    const a = await settled(), b = await settled(), aud = wallet();
    await createGrant(a.me.address, a.id, { auditor: aud.a.address, label: 'Ada', level: 'summary', expiresInDays: 7 });
    expect((await auditorList(aud.address)).map((i) => i.id)).toEqual([a.id]);
    await expect(auditorInvoice(aud.address, b.id)).rejects.toMatchObject({ status: 404 });
    const text = JSON.stringify(await auditorInvoice(aud.address, a.id)), r = (await receiptFor(a.id))!.receipt;
    for (const secret of ['Acme', 'secret-widgets', r.recipient, r.destinationTxHash, a.me.address]) expect(text).not.toContain(secret);
    await createGrant(a.me.address, a.id, { auditor: aud.a.address, label: 'Ada', level: 'full', expiresInDays: 7 });
    expect(JSON.stringify(await auditorInvoice(aud.address, a.id))).toContain('Acme');
    const g = (await listGrants(a.me.address, a.id)).find((x) => x.active)!; await revokeGrant(a.me.address, a.id, g.id);
    await expect(auditorInvoice(aud.address, a.id)).rejects.toMatchObject({ status: 404 });
  });
  it('expires grants', async () => {
    const a = await settled(), aud = wallet(), g = await createGrant(a.me.address, a.id, { auditor: aud.a.address, label: 'x', level: 'full', expiresInDays: 1 });
    await pool().query("UPDATE grants SET expires_at = now() - interval '1s' WHERE id = $1", [g.id]); await expect(auditorInvoice(aud.address, a.id)).rejects.toThrow();
  });
});
describe('payment manipulation', () => {
  it.each([
    ['public fallback', (q: any) => { q.quoteRequest.confidentiality = 'public'; return q; }], ['substituted recipient', (q: any) => { q.quoteRequest.recipient = '0x9999999999999999999999999999999999999999'; return q; }],
    ['reduced output', (q: any) => { q.quote.minAmountOut = '1'; return q; }], ['malformed body', () => ({}) as any],
  ])('refuses a quote with %s', async (_n, m) => {
    w.mutateQuote = m; const me = wallet(), { id } = await createInvoice(me.address, invoice());
    await expect(requestQuote(me.address, id, crypto.randomUUID())).rejects.toThrow(); expect(await statusOf(id)).toBe('OPEN');
  });
  it('refuses an unsigned quote', async () => { w.signatureOk = false; const me = wallet(), { id } = await createInvoice(me.address, invoice()); await expect(requestQuote(me.address, id, crypto.randomUUID())).rejects.toThrow(/signature/); });
  it('never shows a tampered payload for signing', async () => { w.mutatePayload = (p: any) => { p.intents[0].receiver_id = 'attacker'; return p; }; await expect(toAuthorizing()).rejects.toThrow(/different address/); });
  it('refuses signatures from another wallet or over other text', async () => {
    const s = await toAuthorizing();
    await expect(submitPayment(s.me.address, s.id, s.paymentId, await wallet().a.signMessage({ message: s.payload }))).rejects.toThrow();
    await expect(submitPayment(s.me.address, s.id, s.paymentId, await s.me.a.signMessage({ message: 'x' }))).rejects.toThrow();
    await expect(submitPayment(s.me.address, s.id, s.paymentId, '0x12')).rejects.toThrow(); expect(w.calls.submit).toBe(0);
  });
});
describe('stored data and input', () => {
  it('keeps commercial terms out of plaintext storage', async () => {
    const s = await settled(), dump = JSON.stringify([(await pool().query('SELECT i.*, encode(terms,\'escape\') t FROM invoices i WHERE id=$1', [s.id])).rows, (await pool().query("SELECT s.*, encode(receipt,'escape') r FROM settlements s WHERE invoice_id=$1", [s.id])).rows, (await pool().query('SELECT * FROM events WHERE invoice_id=$1', [s.id])).rows]);
    const r = (await receiptFor(s.id))!.receipt; for (const x of ['Acme', 'secret-widgets', r.recipient, r.destinationTxHash]) expect(dump).not.toContain(x);
  });
  it('binds ciphertext to its record and detects tampering', () => { const b = seal('x', 'a'); expect(() => open(b, 'b')).toThrow(); b[b.length - 1]! ^= 1; expect(() => open(b, 'a')).toThrow(); });
  it('stores hostile text as text', async () => {
    const me = wallet(), evil = `'); DROP TABLE invoices; -- <script>alert(1)</script>`, { id } = await createInvoice(me.address, invoice({ reference: evil.slice(0, 60), description: evil }));
    expect((await supplierView(await getOwned(me.address, id))).description).toBe(evil); await expect(getOwned(me.address, "' OR '1'='1")).rejects.toMatchObject({ status: 404 });
  });
  it('checks files by content and size, and encrypts them', async () => {
    const me = wallet(), { id } = await createInvoice(me.address, invoice());
    await expect(saveDocument(me.address, id, 'x.pdf', Buffer.from('<html>'))).rejects.toThrow(/PDF/); await expect(saveDocument(me.address, id, 'x.pdf', Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(2 * 1024 * 1024)]))).rejects.toThrow(/2 MB/);
    await saveDocument(me.address, id, '../"evil\r\n.pdf', Buffer.from('%PDF-secret')); const d = await readDocument(id); expect(d.body.toString()).toBe('%PDF-secret'); expect(d.name).not.toMatch(/["\r\n/]/);
    expect((await pool().query('SELECT body FROM documents WHERE invoice_id=$1', [id])).rows[0].body.toString()).not.toContain('secret');
  });
});
describe('request handling', () => {
  const post = (o: Record<string, string>, b = '{}') => new NextRequest('http://localhost:3000/api/t', { method: 'POST', headers: o, body: b }), ctx = { params: Promise.resolve({}) };
  const h = route(async (r) => { await body(r, 50); return { ok: 1 }; });
  it('blocks cross-site and origin-less writes', async () => {
    expect((await h(post({ origin: 'https://evil.example' }), ctx)).status).toBe(403); expect((await h(post({}), ctx)).status).toBe(403); expect((await h(post({ origin: 'http://localhost:3000' }), ctx)).status).toBe(200);
  });
  it('rejects oversized and invalid JSON', async () => { const o = { origin: 'http://localhost:3000' }; expect((await h(post(o, 'x'.repeat(60)), ctx)).status).toBe(413); expect((await h(post(o, '{'), ctx)).status).toBe(400); });
  it('counts each kind of request separately, whatever the invoice', async () => {
    const ip = '203.0.113.77', to = (h: (r: NextRequest, c: { params: Promise<Record<string, never>> }) => Promise<Response>, path: string, method = 'POST') => h(new NextRequest(`http://localhost:3000${path}`, { method, headers: { origin: process.env.APP_ORIGIN ?? 'http://localhost:3000', 'x-forwarded-for': ip } }), { params: Promise.resolve({}) }).then((r) => r.status);
    const strict = route(async () => ({}), { limit: 2 }), loose = route(async () => ({}));
    for (let i = 0; i < 5; i++) { expect(await to(loose, `/api/invoices/inv_${i}/quote`)).toBe(200); expect(await to(loose, '/api/invoices/x', 'GET')).toBe(200); }
    expect([await to(strict, '/api/invoices/a/document'), await to(strict, '/api/invoices/b/document'), await to(strict, '/api/invoices/c/document')]).toEqual([200, 200, 429]);
    expect([await to(strict, '/api/verify/a', 'GET'), await to(strict, '/api/verify/b', 'GET'), await to(strict, '/api/verify/c', 'GET')]).toEqual([200, 200, 429]);
  });
  it('rate limits by the address the proxy saw', async () => {
    const l = route(async () => 1, { limit: 2 }), hit = (spoof: string) => l(post({ origin: 'http://localhost:3000', 'x-forwarded-for': `${spoof}, 9.9.9.9` }), ctx);
    expect([(await hit('1')).status, (await hit('2')).status, (await hit('3')).status]).toEqual([200, 200, 429]);
  });
  it('does not leak internal errors', async () => { const r = await route(async () => { throw new Error('secret-widgets'); })(new NextRequest('http://localhost:3000/api/t'), ctx); expect(r.status).toBe(500); expect(await r.text()).not.toContain('secret'); });
});
