'use client';
import { useRouter } from 'next/navigation';
import { InvoiceForm } from '@/components/invoice-form';
import { Gate } from '@/components/providers';
export default function Page() {
  const router = useRouter();
  return <Gate title="Sign in to create an invoice" why="Your invoice is encrypted and tied to your wallet address.">{() => <div className="mx-auto max-w-3xl"><h1 className="mb-9">New invoice</h1><InvoiceForm onDone={(id) => router.push(`/invoices/${id}`)} /></div>}</Gate>;
}
