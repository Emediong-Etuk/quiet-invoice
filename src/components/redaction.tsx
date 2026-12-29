'use client';
import { useState } from 'react';
/** The product in one picture: the same payment, as the parties and as the public see it. */
export function Redaction() {
  const [pub, set] = useState(true);
  const rows: [string, string, boolean][] = [['Paid by', 'Your business', false], ['Invoice', 'INV-1042', false], ['Exchange', '1,254.10 USDT to USDC', false], ['Received', '1,250.00 USDC', true], ['Received by', '0x7Ac3…91Be', true]];
  return <div className="rounded-2xl bg-white p-5 text-ink shadow-[0_24px_60px_-24px_rgb(0_0_0/0.5)] sm:p-7">
    <div role="group" aria-label="Choose who is looking" className="grid grid-cols-2 gap-1 rounded-lg bg-panel p-1">{([['What the public sees', true], ['What you see', false]] as const).map(([l, v]) => <button key={l} aria-pressed={pub === v} onClick={() => set(v)} className={`min-h-11 rounded-md px-2 text-[15px] font-semibold ${pub === v ? 'bg-white shadow-sm' : 'text-soft'}`}>{l}</button>)}</div>
    <dl className="rows mt-3">{rows.map(([k, v, open]) => <div key={k}><dt>{k}</dt><dd className="num"><span className={`redact px-1.5 ${pub && !open ? '' : 'off'}`} aria-hidden={pub && !open}>{v}</span>{pub && !open && <span className="sr-only">Hidden</span>}</dd></div>)}</dl>
    <p className="hint mt-3" aria-live="polite">{pub ? 'The payout is a normal public transaction. It does not name you or the invoice.' : 'You, your supplier and any auditor you choose see the details.'} Example figures.</p>
  </div>;
}
