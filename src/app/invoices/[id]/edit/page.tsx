'use client';
import { useRouter } from 'next/navigation';
import { use } from 'react';
import { InvoiceForm } from '@/components/invoice-form';
import { Gate } from '@/components/providers';
import { Loading, Notice } from '@/components/ui';
import { useInvoice } from '@/components/use-invoice';
import { explain } from '@/lib/client';
function Body({ id }: { id: string }) {
  const q = useInvoice(id), router = useRouter();
  if (q.isPending) return <Loading what="invoice" />;
  if (!q.data) return <Notice tone="error">{explain(q.error)}</Notice>;
  return <div className="mx-auto max-w-3xl"><h1 className="mb-4">Edit invoice</h1><p className="mb-9 text-soft">If the supplier already confirmed the details, they will need to confirm again.</p><InvoiceForm existing={q.data.invoice} onDone={() => { void q.refetch(); router.push(`/invoices/${id}`); }} /></div>;
}
export default function Page({ params }: { params: Promise<{ id: string }> }) { const { id } = use(params); return <Gate title="Sign in to edit this invoice" why="Only the business that created it can change it.">{() => <Body id={id} />}</Gate>; }
