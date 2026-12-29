'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Gate } from '@/components/providers';
import { Loading, Notice, StatusBadge } from '@/components/ui';
import { api, day, explain } from '@/lib/client';
import type { Status } from '@/lib/state';
function Body() {
  const q = useQuery({ queryKey: ['audit'], queryFn: () => api<{ invoices: { id: string; reference: string; status: Status; level: string; expiresAt: string }[] }>('audit') });
  if (q.isPending) return <Loading what="shared invoices" />;
  if (q.error) return <Notice tone="error">{explain(q.error)}</Notice>;
  return <div className="grid gap-8"><div><h1>Shared with you</h1><p className="mt-3 text-soft">Invoices that a business has let this wallet audit. Each view is recorded for them.</p></div>{q.data.invoices.length === 0 ? <div className="rounded-xl bg-panel px-6 py-14 text-center"><h2 className="text-xl!">Nothing shared yet</h2><p className="mt-2 text-soft">Give the business your wallet address so they can grant access.</p></div> : <ul className="divide-y divide-line border-y border-line">{q.data.invoices.map((i) => <li key={i.id}><Link href={`/audit/${i.id}`} className="flex items-center justify-between gap-4 px-1 py-4 hover:bg-panel"><span><b>{i.reference}</b><span className="block text-[15px] text-soft">{i.level === 'full' ? 'Full access' : 'Summary'} until {day(i.expiresAt)}</span></span><StatusBadge status={i.status} /></Link></li>)}</ul>}</div>;
}
export default function Page() { return <Gate title="Auditor sign-in" why="Use the wallet address that the business gave access to.">{() => <Body />}</Gate>; }
