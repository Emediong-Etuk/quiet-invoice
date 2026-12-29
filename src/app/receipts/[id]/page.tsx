'use client';
import { use } from 'react';
import { Gate } from '@/components/providers';
import { Loading, Notice } from '@/components/ui';
import { useInvoice } from '@/components/use-invoice';
import { Receipt } from '@/components/views';
import { explain } from '@/lib/client';
function Body({ id }: { id: string }) {
  const q = useInvoice(id);
  if (q.isPending) return <Loading what="receipt" />;
  if (!q.data) return <Notice tone="error">{explain(q.error)}</Notice>;
  return <div className="mx-auto grid max-w-3xl gap-6"><h1>Receipt</h1>{q.data.settlement ? <Receipt r={q.data.settlement.receipt} hash={q.data.settlement.hash} /> : <Notice>There is no receipt yet. One is issued after we have read the payout from the supplier’s network.</Notice>}</div>;
}
export default function Page({ params }: { params: Promise<{ id: string }> }) { const { id } = use(params); return <Gate title="Sign in to open this receipt" why="Receipts are private to the parties. Suppliers open theirs from their invoice link.">{() => <Body id={id} />}</Gate>; }
