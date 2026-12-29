'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { use } from 'react';
import { AuditView, type AuditDetail } from '@/components/audit-view';
import { Gate } from '@/components/providers';
import { Loading, Notice } from '@/components/ui';
import { api, ApiError, explain } from '@/lib/client';
function Body({ id }: { id: string }) {
  const q = useQuery({ queryKey: ['audit', id], retry: false, refetchOnWindowFocus: false, queryFn: () => api<AuditDetail>(`audit/${id}`) });
  return <div className="mx-auto grid max-w-3xl gap-6"><Link href="/audit" className="font-medium text-blue">All shared invoices</Link>{q.isPending ? <Loading what="invoice" /> : q.data ? <AuditView v={q.data} /> : <Notice tone="error">{q.error instanceof ApiError && q.error.code === 'not_found' ? 'You do not have access to this invoice.' : explain(q.error)}</Notice>}</div>;
}
export default function Page({ params }: { params: Promise<{ id: string }> }) { const { id } = use(params); return <Gate title="Auditor sign-in" why="Use the wallet address that the business gave access to.">{() => <Body id={id} />}</Gate>; }
