'use client';
import { label, type AssetKey } from '@/lib/assets';
import { day, download, moment } from '@/lib/client';
import type { ReceiptBody } from '@/lib/receipt';
import type { Status } from '@/lib/state';
import { Notice, Rows, StatusBadge } from './ui';
import { exact, Receipt } from './views';
export interface AuditDetail { id: string; level: 'summary' | 'full'; accessUntil: string; reference: string; status: Status; destination: AssetKey; amount: string; minimum: string; dueAt: string; commitment: string; settlement: { hash: string; receiptId: string; amountReceived: string; settledAt: string } | null; full: { supplierName: string; supplierAddress: string; source: AssetKey; description: string; receipt: { receipt: ReceiptBody; hash: string } | null; document: { name: string } | null } | null }
export function AuditView({ v, sample }: { v: AuditDetail; sample?: boolean }) {
  return <div className="grid gap-6" data-tour="audit"><div><p className="flex items-center gap-3 text-soft"><StatusBadge status={v.status} />{v.level === 'full' ? 'Full access' : 'Summary access'} until {day(v.accessUntil)}</p><h1 className="mt-3">{v.reference}</h1></div>
    <section className="card"><Rows rows={[...(v.full ? [['Supplier', v.full.supplierName], ['Supplier address', <span key="s" className="mono">{v.full.supplierAddress}</span>], ['Paid with', label(v.full.source)], ...(v.full.description ? [['Note', v.full.description]] : [])] as [string, React.ReactNode][] : []), ['Invoice amount', exact(v.amount, v.destination)], ['Agreed minimum', exact(v.minimum, v.destination)], ['Paid out as', label(v.destination)], ['Due', moment(v.dueAt)], ['Commitment', <span key="c" className="mono">{v.commitment}</span>], ...(v.settlement ? [['Received', exact(v.settlement.amountReceived, v.destination)], ['Settled', moment(v.settlement.settledAt)]] as [string, string][] : [])]} /></section>
    {!v.full && <Notice>The business shared a summary. The supplier and the payout transaction are left out, so you cannot check the payment independently. Ask for full access if you need to.</Notice>}
    {v.full?.receipt && <Receipt r={v.full.receipt.receipt} hash={v.full.receipt.hash} sample={sample} />}
    <button className="btn alt justify-self-start" disabled={sample} onClick={() => download(`audit-${v.id}.json`, JSON.stringify({ exportedAt: new Date().toISOString(), ...v }, null, 2))}>Download report</button></div>;
}
