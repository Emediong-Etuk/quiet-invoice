'use client';
import { ASSETS, CHAINS, type AssetKey } from '@/lib/assets';
import { moment } from '@/lib/client';
import type { ReceiptBody } from '@/lib/receipt';
import { isInFlight, isPayable, type Status } from '@/lib/state';
import { Notice, Rows, StatusBadge } from './ui';
import { exact, Receipt, Tracker } from './views';
export interface SupplierInvoice { id: string; status: Status; reference: string; supplierName: string; supplierAddress: string; destination: AssetKey; amount: string; minimum: string; dueAt: string; description: string; supplierConfirmedAt: string | null; commitment: string; document: { name: string; mime: string } | null; settlement: { receipt: ReceiptBody; hash: string } | null }
export function SupplierView({ v, onConfirm, onDocument, sample }: { v: SupplierInvoice; onConfirm: () => void; onDocument?: () => void; sample?: boolean }) {
  const d = ASSETS[v.destination];
  return <div className="grid gap-6" data-tour="supplier">
    <div><p className="flex items-center gap-3 text-soft"><StatusBadge status={v.status} />{v.reference}</p><h1 className="mt-3">{v.status === 'SETTLED' ? 'You have been paid' : `${v.supplierName}, you are due ${exact(v.amount, v.destination)}`}</h1></div>
    {v.settlement ? <Receipt r={v.settlement.receipt} hash={v.settlement.hash} sample={sample} /> : <section className="card grid gap-5">
      <Rows rows={[['You receive', exact(v.amount, v.destination)], ['On', CHAINS[d.chain].name], ['Never less than', exact(v.minimum, v.destination)], ['At your address', <span key="a" className="mono">{v.supplierAddress}</span>], ['Pay by', moment(v.dueAt)], ...(v.description ? [['Note', v.description] as [string, string]] : [])]} />
      {v.document && onDocument && <button className="btn quiet justify-self-start" onClick={onDocument}>Download {v.document.name}</button>}
      {v.supplierConfirmedAt ? <Notice tone="ok">You confirmed these details on {moment(v.supplierConfirmedAt)}.</Notice> : isPayable(v.status) && <div className="grid gap-3"><p className="text-[15px]">Check every character of the address. If anything is wrong, tell the business before they pay. You cannot change it here.</p><button className="btn justify-self-start" onClick={onConfirm}>These details are correct</button></div>}
      {isInFlight(v.status) && <Tracker status={v.status} />}{v.status === 'EXPIRED' && <Notice tone="warn">The payment date has passed. Ask the business to reopen the invoice.</Notice>}{v.status === 'CANCELLED' && <Notice tone="warn">The business cancelled this invoice.</Notice>}{(v.status === 'REFUNDED' || v.status === 'FAILED') && <Notice tone="warn">The last payment did not complete. You have not been paid yet.</Notice>}
    </section>}</div>;
}
