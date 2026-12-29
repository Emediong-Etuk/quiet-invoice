'use client';
/** Presentation only. The signed-in app and the sample preview render these same views. */
import { useState, type ReactNode } from 'react';
import { ASSETS, CHAINS, label, type AssetKey, type ChainKey } from '@/lib/assets';
import { day, download, moment } from '@/lib/client';
import { formatAmount } from '@/lib/money';
import type { ReceiptBody } from '@/lib/receipt';
import { FILTERS, isInFlight, type Filter, type Status } from '@/lib/state';
import { Copy, Rows, StatusBadge, Tx } from './ui';

export interface Inv { id: string; status: Status; reference: string; supplierName: string; supplierAddress: string; source: AssetKey; destination: AssetKey; amount: string; minimum: string; dueAt: string; description: string; commitment: string; supplierConfirmedAt: string | null; createdAt: string; updatedAt: string }
export interface Event { actor: string; kind: string; detail: string | null; at: string }
export const money = (units: string, key: AssetKey) => `${formatAmount(units, ASSETS[key].decimals, 2)} ${ASSETS[key].symbol}`;
export const exact = (units: string, key: AssetKey) => `${formatAmount(units, ASSETS[key].decimals)} ${ASSETS[key].symbol}`;

export function Dashboard({ invoices, onOpen, action }: { invoices: Inv[]; onOpen: (id: string) => void; action: ReactNode }) {
  const [filter, setFilter] = useState<Filter>('all');
  const count = (f: Filter) => invoices.filter((i) => (FILTERS[f] as readonly Status[]).includes(i.status)).length;
  // USDT and USDC are both dollar stablecoins; sum in 18 decimals.
  const volume = invoices.filter((i) => i.status === 'SETTLED').reduce((s, i) => s + BigInt(i.amount) * 10n ** BigInt(18 - ASSETS[i.destination].decimals), 0n);
  const shown = invoices.filter((i) => (FILTERS[filter] as readonly Status[]).includes(i.status));
  const stats: [string, ReactNode][] = [['Settled volume', `$${formatAmount(volume, 18, 2)}`], ['Invoices', invoices.length], ['Pending', count('pending')], ['Settled', count('settled')], ['Failed', count('failed')], ['Expired', count('expired')]];
  return (
    <div className="grid gap-8">
      <div className="flex flex-wrap items-end justify-between gap-4"><h1>Invoices</h1>{action}</div>
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-3 lg:grid-cols-[1.8fr_repeat(5,1fr)]" data-tour="stats">
        {stats.map(([k, v], i) => <div key={k} className={`p-4 md:p-5 ${i ? 'bg-white' : 'bg-ink text-white'}`}><dt className={`text-[14.5px] ${i ? 'text-soft' : 'text-white/75'}`}>{k}</dt><dd className="num mt-1 text-2xl font-semibold tracking-tight">{v}</dd></div>)}
      </dl>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter invoices">{(Object.keys(FILTERS) as Filter[]).map((f) => <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)} className={`min-h-10 rounded-full px-4 text-[15px] font-medium capitalize ${filter === f ? 'bg-ink text-white' : 'bg-panel hover:bg-line'}`}>{f}</button>)}</div>
      {shown.length === 0 ? <div className="rounded-xl bg-panel px-6 py-14 text-center"><h2 className="text-xl!">{invoices.length ? 'Nothing here' : 'No invoices yet'}</h2><p className="mt-2 text-soft">{invoices.length ? 'No invoices match this filter.' : 'Add a supplier’s invoice to pay it from your private balance.'}</p></div> : (
        <ul className="divide-y divide-line border-y border-line">{shown.map((i) => <li key={i.id}><button onClick={() => onOpen(i.id)} className="grid w-full grid-cols-[1fr_auto] items-center gap-x-5 gap-y-1 px-1 py-4 text-left hover:bg-panel md:grid-cols-[1.4fr_1fr_1.2fr_130px]">
          <span><span className="block font-semibold">{i.supplierName}</span><span className="text-[15px] text-soft">{i.reference}</span></span>
          <span className="num text-right font-semibold md:text-left">{money(i.amount, i.destination)}</span>
          <span className="text-[15px] text-soft">{CHAINS[ASSETS[i.destination].chain].name}, due {day(i.dueAt)}</span><span className="justify-self-end"><StatusBadge status={i.status} /></span></button></li>)}</ul>)}
    </div>
  );
}

export const Terms = ({ i }: { i: Inv }) => <Rows rows={[
  ['Supplier receives', <span key="a" className="num">{exact(i.amount, i.destination)}</span>], ['On', CHAINS[ASSETS[i.destination].chain].name], ['Never less than', <span key="m" className="num">{exact(i.minimum, i.destination)}</span>],
  ['Supplier address', <span key="s" className="mono">{i.supplierAddress}</span>], ['You pay with', label(i.source)], ['Pay by', moment(i.dueAt)], ...(i.description ? [['Note', i.description] as [string, ReactNode]] : []),
]} />;

const STEPS: { title: string; text: string; done: Status[] }[] = [
  { title: 'Signed and submitted', text: 'NEAR Intents has your signed payment.', done: ['SOURCE_SUBMITTED', 'SOURCE_CONFIRMED', 'PROCESSING', 'SETTLED'] },
  { title: 'Taken from your private balance', text: 'Not visible on any public chain.', done: ['SOURCE_CONFIRMED', 'PROCESSING', 'SETTLED'] },
  { title: 'Paid out to the supplier', text: 'A public transaction on the supplier’s network.', done: ['SETTLED'] },
  { title: 'Checked on the supplier’s network', text: 'We read the transaction ourselves before marking this settled.', done: ['SETTLED'] },
];
export function Tracker({ status, note }: { status: Status; note?: string | null }) {
  const current = STEPS.findIndex((s) => !s.done.includes(status));
  return <div data-tour="tracker"><ol className="grid gap-0">{STEPS.map((s, n) => {
    const done = s.done.includes(status), now = n === current && isInFlight(status);
    return <li key={s.title} className="grid grid-cols-[28px_1fr] gap-3"><span className="flex flex-col items-center"><span className={`mt-1 grid size-5 place-items-center rounded-full ${done ? 'bg-green' : now ? 'pulse bg-violet' : 'bg-line'}`}>{done && <svg width="11" height="9" aria-hidden><path d="M1 4.5 4 7.5 10 1" fill="none" stroke="#fff" strokeWidth="2" /></svg>}</span>{n < 3 && <span className={`w-0.5 flex-1 ${done ? 'bg-green' : 'bg-line'}`} />}</span><span className="pb-5"><b className="font-semibold">{s.title}</b><span className="block text-[15px] text-soft">{s.text}</span></span></li>;
  })}</ol>{note && <p className="hint" role="status">{note}</p>}</div>;
}
const KIND: Record<string, string> = { created: 'Invoice created', edited: 'Terms changed', document: 'Document attached', link_created: 'Supplier link created', link_revoked: 'Supplier link revoked', confirmed: 'Supplier confirmed the details', grant_created: 'Auditor access given', grant_revoked: 'Auditor access revoked', viewed: 'Auditor viewed this invoice', published: 'Evidence published', unpublished: 'Evidence unpublished', rejected: 'Payment rejected, nothing moved', reopened: 'Failed payment expired, invoice reopened' };
export const History = ({ events }: { events: Event[] }) => <ol className="grid gap-2.5 text-[15px]">{events.map((e, n) => <li key={n} className="flex justify-between gap-4"><span>{e.kind === 'status' ? <StatusBadge status={e.detail as Status} /> : KIND[e.kind] ?? e.kind}</span><time className="shrink-0 text-soft">{moment(e.at)}</time></li>)}</ol>;

const chainOf = (id: number) => (Object.keys(CHAINS) as ChainKey[]).find((k) => CHAINS[k].id === id)!;
export function Receipt({ r, hash, sample = false }: { r: ReceiptBody; hash: string; sample?: boolean }) {
  const amt = (v: string, a: ReceiptBody['source']) => <span className="num">{formatAmount(v, a.decimals)} {a.symbol}</span>;
  return (
    <article className="card grid gap-6" data-tour="receipt">
      <header className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-soft">Receipt for {r.invoiceReference}</p><p className="num mt-1 text-4xl font-semibold tracking-tight">{amt(r.amountReceived, r.destination)}</p></div><StatusBadge status="SETTLED" /></header>
      <Rows rows={[['Received on', r.destination.network], ['Received by', <span key="r" className="mono">{r.recipient}</span>], ['Paid from private balance', amt(r.amountPaid, r.source)], ['Fees and exchange cost', amt(r.costAboveFaceValue, r.source)], ['Agreed minimum', amt(r.minimumRequired, r.destination)], ['Settled', moment(r.settledAt)],
        ['Payout transaction', sample ? 'None: sample data' : <Tx key="t" chain={chainOf(r.destination.chainId)} hash={r.destinationTxHash} />], ['Receipt ID', <span key="i" className="mono">{r.receiptId}</span>], ['Receipt fingerprint', <span key="h" className="mono">{hash}</span>]]} />
      <div className="rounded-lg bg-panel p-4 text-[15px]"><p><b>What was checked.</b> {sample ? 'Nothing: this receipt shows the layout only.' : 'We read the payout from the supplier’s network. The private step is reported by NEAR Intents and cannot be checked publicly.'}</p><p className="mt-2">The fingerprint shows whether this receipt was changed. It does not prove payment by itself; the payout transaction does.</p></div>
      <div className="no-print flex flex-wrap gap-2"><button className="btn alt" onClick={() => download(`receipt-${r.receiptId}.json`, JSON.stringify({ receipt: r, hash }, null, 2))} disabled={sample}>Download receipt file</button><button className="btn alt" onClick={() => print()}>Print or save PDF</button>{!sample && <Copy text={r.receiptId} label="Copy receipt ID" />}</div>
    </article>
  );
}
