'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Gate } from '@/components/providers';
import { Loading, Notice } from '@/components/ui';
import { Dashboard, type Inv } from '@/components/views';
import { api, explain } from '@/lib/client';
function Body() {
  const router = useRouter(), q = useQuery({ queryKey: ['invoices'], queryFn: () => api<{ invoices: Inv[] }>('invoices') });
  if (q.isPending) return <Loading what="invoices" />;
  if (q.error) return <Notice tone="error">{explain(q.error)}</Notice>;
  return <Dashboard invoices={q.data.invoices} onOpen={(id) => router.push(`/invoices/${id}`)} action={<Link className="btn" href="/invoices/new">New invoice</Link>} />;
}
export default function Page() { return <Gate title="Sign in to your invoices" why="Your wallet address is your account. Invoices are visible only to you and the people you share them with.">{() => <Body />}</Gate>; }
