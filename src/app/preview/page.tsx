'use client';
import 'driver.js/dist/driver.css';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AuditView } from '@/components/audit-view';
import { InvoiceForm } from '@/components/invoice-form';
import { SupplierView } from '@/components/supplier-view';
import { Notice, Rows, SampleBanner } from '@/components/ui';
import { Dashboard, exact, money, Receipt, Tracker } from '@/components/views';
import { sampleAudit, sampleInvoices, sampleReceipt, sampleSupplier } from '@/lib/sample';
import { startTour, TOUR_KEY, type Tab } from '@/lib/tour';
const TABS: [Tab, string][] = [['dashboard', 'Dashboard'], ['create', 'Create invoice'], ['pay', 'Pay'], ['track', 'Track'], ['supplier', 'Supplier'], ['receipt', 'Receipt'], ['audit', 'Auditor']];
const TAB_FOR: Partial<Record<string, Tab>> = { OPEN: 'pay', PROCESSING: 'track', SETTLED: 'receipt' };
export default function Page() {
  const [tab, setTab] = useState<Tab>('dashboard'), [done, setDone] = useState(true), [msg, setMsg] = useState(''), [level, setLevel] = useState<'summary' | 'full'>('summary'), i = sampleInvoices[0]!;
  const show = (t: Tab) => { setTab(t); setMsg(''); history.replaceState(null, '', `#${t}`); };
  useEffect(() => { setDone(localStorage.getItem(TOUR_KEY) === 'done'); const h = location.hash.slice(1); if (TABS.some(([k]) => k === h)) setTab(h as Tab); }, []);
  const demoOnly = () => setMsg('This is sample data, so nothing was saved or sent. Sign in to do it for real.');
  return <><SampleBanner /><main className="wrap py-8 md:py-10">
    <div className="mb-8 flex flex-wrap items-center justify-between gap-4"><nav aria-label="Sample screens" className="-mx-1 flex max-w-full gap-1 overflow-x-auto px-1 py-1">{TABS.map(([k, l]) => <button key={k} aria-current={tab === k ? 'page' : undefined} onClick={() => show(k)} className={`min-h-11 shrink-0 rounded-lg px-3.5 font-medium ${tab === k ? 'bg-ink text-white' : 'hover:bg-panel'}`}>{l}</button>)}</nav><button className="btn alt" onClick={() => void startTour(show, () => setDone(true))}>{done ? 'Restart tour' : 'Take the tour'}</button></div>
    {msg && <div className="mb-6"><Notice>{msg}</Notice></div>}
    {tab === 'dashboard' && <Dashboard invoices={sampleInvoices} onOpen={(id) => { const t = TAB_FOR[sampleInvoices.find((x) => x.id === id)!.status]; if (t) show(t); else setMsg('Open invoices, payments under way and settled invoices can be opened in this sample.'); }} action={<button className="btn" onClick={() => show('create')}>New invoice</button>} />}
    {tab === 'create' && <div className="mx-auto max-w-3xl"><h1 className="mb-9">New invoice</h1><InvoiceForm sample onDone={demoOnly} /></div>}
    {tab === 'pay' && <div className="mx-auto grid max-w-3xl gap-6"><h1>Pay {i.supplierName}</h1><section className="card grid gap-5"><div data-tour="quote"><Rows rows={[['Supplier receives', <b key="a" className="num text-xl">{exact(i.amount, i.destination)}</b>], ['On', 'Base'], ['Leaves your private balance', 'up to 1,265.40 USDT'], ['Expected cost', `about ${money('1252870000000000000000', i.source)}; the rest comes back`], ['Payout network fee, included', '0.004 USDC'], ['Rate', '1 USDC = 1.0023 USDT'], ['Usual time', '14 seconds'], ['Mode', 'Confidential'], ['Quote valid for', <span key="q" className="num">9:42</span>]]} /></div><div data-tour="sign"><button className="btn" onClick={demoOnly}>Sign and pay {money(i.amount, i.destination)}</button><p className="hint mt-3">Your wallet shows a message to sign, not a transaction.</p></div></section></div>}
    {tab === 'track' && <div className="mx-auto grid max-w-3xl gap-6"><h1>Payment to {sampleInvoices[1]!.supplierName}</h1><section className="card"><Tracker status="PROCESSING" /></section></div>}
    {tab === 'supplier' && <div className="mx-auto max-w-3xl"><SupplierView v={sampleSupplier} onConfirm={demoOnly} sample /></div>}
    {tab === 'receipt' && <div className="mx-auto grid max-w-3xl gap-6"><h1>Receipt</h1><Receipt r={sampleReceipt.receipt} hash={sampleReceipt.hash} sample /></div>}
    {tab === 'audit' && <div className="mx-auto grid max-w-3xl gap-6"><div className="flex flex-wrap items-center gap-2" role="group" aria-label="Access level"><span className="mr-2 text-soft">See it with</span>{(['summary', 'full'] as const).map((l) => <button key={l} aria-pressed={level === l} onClick={() => setLevel(l)} className={`min-h-10 rounded-full px-4 font-medium ${level === l ? 'bg-ink text-white' : 'bg-panel'}`}>{l === 'full' ? 'Full access' : 'Summary access'}</button>)}</div><AuditView v={sampleAudit(level)} sample /><div className="flex flex-wrap gap-x-7 gap-y-2 font-semibold text-blue"><span data-tour="evidence" className="flex gap-7"><Link href="/verify">Verify a receipt</Link><Link href="/explorer">Published payments</Link></span><Link data-tour="docs" href="/docs">Documentation</Link></div></div>}
  </main></>;
}
