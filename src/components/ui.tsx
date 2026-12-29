'use client';
import { useState, type ReactNode } from 'react';
import { CHAINS, txUrl, type ChainKey } from '@/lib/assets';
import { short } from '@/lib/client';
import { STATUS_LABEL, type Status } from '@/lib/state';

const TONE: Partial<Record<Status, string>> = {
  SETTLED: 'bg-green-pale! text-green!', FAILED: 'bg-red-pale! text-red!', EXPIRED: 'bg-amber-pale! text-amber!', REFUND_PENDING: 'bg-amber-pale! text-amber!',
  SOURCE_SUBMITTED: 'bg-violet-pale! text-violet!', SOURCE_CONFIRMED: 'bg-violet-pale! text-violet!', PROCESSING: 'bg-violet-pale! text-violet!',
};
export const StatusBadge = ({ status }: { status: Status }) => <span className={`badge ${TONE[status] ?? ''}`}>{STATUS_LABEL[status]}</span>;
export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'error' | 'ok'; children: ReactNode }) {
  const c = { info: 'bg-panel', warn: 'bg-amber-pale text-amber', error: 'bg-red-pale text-red', ok: 'bg-green-pale text-green' }[tone];
  return <div role={tone === 'error' ? 'alert' : 'status'} className={`rounded-lg px-4 py-3 text-[15px] ${c}`}>{children}</div>;
}
export function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}{error ? <span className="err">{error}</span> : hint ? <span className="hint">{hint}</span> : null}</label>;
}
export function Copy({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, set] = useState(false);
  return <button type="button" className="btn quiet" onClick={async () => { await navigator.clipboard.writeText(text); set(true); setTimeout(() => set(false), 1500); }}>{done ? 'Copied' : label}</button>;
}
export const Rows = ({ rows }: { rows: [string, ReactNode][] }) => <dl className="rows">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
export const Tx = ({ chain, hash }: { chain: ChainKey; hash: string }) => <a className="mono text-blue underline" href={txUrl(chain, hash)} target="_blank" rel="noreferrer">{short(hash)} on {CHAINS[chain].name}</a>;
export const Loading = ({ what }: { what: string }) => <div className="pulse grid gap-3" role="status" aria-label={`Loading ${what}`}><div className="h-9 w-2/5 rounded bg-panel" /><div className="h-40 rounded-xl bg-panel" /><div className="h-24 rounded-xl bg-panel" /></div>;
export const SampleBanner = () => <div className="bg-amber-pale py-2.5 text-center text-[15px] font-semibold text-amber" data-testid="sample-banner"><div className="wrap">Illustrative data – no blockchain transaction has occurred.</div></div>;
