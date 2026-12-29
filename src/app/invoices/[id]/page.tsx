'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { use, useState } from 'react';
import { Gate } from '@/components/providers';
import { Copy, Field, Loading, Notice, StatusBadge } from '@/components/ui';
import { useInvoice, type Detail } from '@/components/use-invoice';
import { exact, History, Terms, Tracker } from '@/components/views';
import { ASSETS, CHAINS } from '@/lib/assets';
import { api, day, download, explain, moment } from '@/lib/client';
import { isCancellable, isEditable, isInFlight, isPayable } from '@/lib/state';

function Share({ id }: { id: string }) {
  const qc = useQueryClient(), q = useQuery({ queryKey: ['links', id], queryFn: () => api<{ links: { id: string; expiresAt: string; active: boolean }[] }>(`invoices/${id}/links`) });
  const [fresh, setFresh] = useState(''), [days, setDays] = useState('30'), [error, setError] = useState('');
  const act = async (f: () => Promise<unknown>) => { setError(''); try { await f(); await qc.invalidateQueries({ queryKey: ['links', id] }); } catch (e) { setError(explain(e)); } };
  return <section className="card grid gap-4"><div><h2 className="text-xl!">Share with the supplier</h2><p className="hint mt-1">Anyone with the link can see this invoice, so send it privately.</p></div>
    {fresh ? <div className="grid gap-2 rounded-lg bg-panel p-4"><p className="mono">{fresh}</p><p className="hint">Shown once. Copy it now.</p><Copy text={fresh} label="Copy link" /></div> :
      <div className="flex flex-wrap items-end gap-3"><Field label="Expires after"><select className="input" value={days} onChange={(e) => setDays(e.target.value)}>{[7, 30, 90].map((d) => <option key={d} value={d}>{d} days</option>)}</select></Field><button className="btn alt" onClick={() => act(async () => setFresh(location.origin + (await api<{ path: string }>(`invoices/${id}/links`, { body: { expiresInDays: Number(days) } })).path))}>Create link</button></div>}
    {error && <Notice tone="error">{error}</Notice>}
    {q.data?.links.filter((l) => l.active).map((l) => <div key={l.id} className="flex items-center justify-between border-t border-line pt-2 text-[15px]"><span>Active until {day(l.expiresAt)}</span><button className="btn quiet danger" onClick={() => act(() => api(`invoices/${id}/links`, { method: 'DELETE', body: { id: l.id } }))}>Revoke</button></div>)}
  </section>;
}
function Audit({ id }: { id: string }) {
  type G = { id: string; auditor: string; label: string; level: string; expiresAt: string; active: boolean; revoked: boolean };
  const qc = useQueryClient(), q = useQuery({ queryKey: ['grants', id], queryFn: () => api<{ grants: G[] }>(`invoices/${id}/grants`) });
  const [f, setF] = useState({ label: '', auditor: '', level: 'summary', expiresInDays: '30' }), [error, setError] = useState('');
  const act = async (fn: () => Promise<unknown>) => { setError(''); try { await fn(); await Promise.all([qc.invalidateQueries({ queryKey: ['grants', id] }), qc.invalidateQueries({ queryKey: ['invoice', id] })]); } catch (e) { setError(explain(e)); } };
  const bind = (k: keyof typeof f) => ({ className: 'input', value: f[k], onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }) });
  return <section className="card grid gap-4"><div><h2 className="text-xl!">Auditor access</h2><p className="hint mt-1">Covers this invoice only. Revoking stops future viewing, but not copies already downloaded.</p></div>
    <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void act(async () => { await api(`invoices/${id}/grants`, { body: { ...f, expiresInDays: Number(f.expiresInDays) } }); setF({ ...f, label: '', auditor: '' }); }); }}>
      <Field label="Auditor name"><input {...bind('label')} required /></Field><Field label="Auditor wallet"><input {...bind('auditor')} required placeholder="0x…" spellCheck={false} /></Field>
      <Field label="They can see"><select {...bind('level')}><option value="summary">Summary, without the supplier</option><option value="full">Everything</option></select></Field><Field label="For"><select {...bind('expiresInDays')}>{[7, 30, 90].map((d) => <option key={d} value={d}>{d} days</option>)}</select></Field>
      <button className="btn alt sm:col-span-2 sm:justify-self-start">Give access</button></form>
    {error && <Notice tone="error">{error}</Notice>}
    {q.data?.grants.map((g) => <div key={g.id} className="flex items-center justify-between gap-3 border-t border-line pt-2 text-[15px]"><span><b>{g.label}</b>, {g.level === 'full' ? 'everything' : 'summary'}<span className="block text-soft">{g.active ? `Until ${day(g.expiresAt)}` : g.revoked ? 'Revoked' : 'Expired'}</span></span>{g.active && <button className="btn quiet danger" onClick={() => act(() => api(`invoices/${id}/grants`, { method: 'DELETE', body: { id: g.id } }))}>Revoke</button>}</div>)}
  </section>;
}
function Body({ id }: { id: string }) {
  const q = useInvoice(id), [error, setError] = useState('');
  if (q.isPending) return <Loading what="invoice" />;
  if (!q.data) return <Notice tone="error">{explain(q.error)}</Notice>;
  const { invoice: i, payment, settlement, document: doc, events }: Detail = q.data, d = ASSETS[i.destination];
  const act = async (f: () => Promise<unknown>) => { setError(''); try { await f(); await q.refetch(); } catch (e) { setError(explain(e)); } };
  const instructions = `Invoice ${i.reference}\nPay: ${exact(i.amount, i.destination)}\nNetwork: ${CHAINS[d.chain].name}\nTo: ${i.supplierAddress}\nBy: ${new Date(i.dueAt).toUTCString()}`;
  return <div className="grid gap-8">
    <div className="flex flex-wrap items-start justify-between gap-5"><div><Link href="/dashboard" className="font-medium text-blue">All invoices</Link><h1 className="mt-2">{i.supplierName}</h1><p className="mt-2 flex flex-wrap items-center gap-3 text-soft"><StatusBadge status={i.status} />{i.reference}</p></div>
      <div className="flex flex-wrap gap-2">{i.status === 'DRAFT' && <button className="btn" onClick={() => act(() => api(`invoices/${id}/open`, { body: {} }))}>Finish draft</button>}{isPayable(i.status) && <Link className="btn" href={`/invoices/${id}/pay`}>Pay invoice</Link>}{isInFlight(i.status) && <Link className="btn" href={`/invoices/${id}/pay`}>Track payment</Link>}{settlement && <Link className="btn" href={`/receipts/${id}`}>View receipt</Link>}{isEditable(i.status) && <Link className="btn alt" href={`/invoices/${id}/edit`}>{i.status === 'EXPIRED' || i.status === 'REFUNDED' ? 'Edit and reopen' : 'Edit'}</Link>}</div></div>
    {error && <Notice tone="error">{error}</Notice>}
    {i.status === 'FAILED' && <Notice tone="error">NEAR Intents reported that this payment failed. The usual cause is a private balance that was too low. The invoice reopens by itself once your signature expires, about three days after signing, so the supplier cannot be paid twice.</Notice>}
    {i.status === 'REFUNDED' && <Notice tone="warn">The payment did not complete and was returned to your private balance. The supplier has not been paid.</Notice>}
    <div className="grid items-start gap-6 lg:grid-cols-[1.35fr_1fr]">
      <div className="grid gap-6"><section className="card"><Terms i={i} />
        <div className="mt-4 flex flex-wrap gap-x-5"><Copy text={instructions} label="Copy payment instructions" /><button className="btn quiet" onClick={() => download(`invoice-${i.reference.replace(/[^\w-]/g, '_')}.txt`, `${instructions}\nSupplier: ${i.supplierName}\nMinimum: ${exact(i.minimum, i.destination)}\n${i.description ? `Note: ${i.description}\n` : ''}Commitment: ${i.commitment}\n`, 'text/plain')}>Download invoice</button>{doc && <a className="btn quiet" href={`/api/invoices/${id}/document`}>Download {doc.name}</a>}{isCancellable(i.status) && <button className="btn quiet danger" onClick={() => confirm('Cancel this invoice? This cannot be undone.') && act(() => api(`invoices/${id}/cancel`, { body: {} }))}>Cancel invoice</button>}</div>
        <p className="hint mt-3">{i.supplierConfirmedAt ? `The supplier confirmed these details on ${moment(i.supplierConfirmedAt)}.` : 'The supplier has not confirmed these details yet.'}</p></section>
        {(isInFlight(i.status) || i.status === 'SETTLED') && <section className="card"><h2 className="mb-5 text-xl!">Payment</h2><Tracker status={i.status} note={payment?.note} /></section>}
        {settlement && <section className="card grid gap-3"><h2 className="text-xl!">Public evidence</h2><p className="text-[15px] text-soft">{settlement.published ? 'The payout transaction is listed publicly. It shows the supplier’s address and the amount, but not your name or wallet.' : 'Only you, the supplier and full-access auditors can see the payout transaction. Publishing it lets anyone inspect it, including the supplier’s address and the amount.'}</p><button className="btn alt justify-self-start" onClick={() => act(() => api(`invoices/${id}/publish`, { body: { published: !settlement.published } }))}>{settlement.published ? 'Stop publishing' : 'Publish evidence'}</button></section>}
        <section className="card"><h2 className="mb-4 text-xl!">History</h2><History events={events} /></section></div>
      <div className="grid gap-6">{i.status !== 'DRAFT' && <Share id={id} />}<Audit id={id} /></div>
    </div></div>;
}
export default function Page({ params }: { params: Promise<{ id: string }> }) { const { id } = use(params); return <Gate title="Sign in to open this invoice" why="Only the business that created it can open this page.">{() => <Body id={id} />}</Gate>; }
