'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Loading, Notice, Tx } from '@/components/ui';
import type { ChainKey } from '@/lib/assets';
import { api, explain, moment } from '@/lib/client';
export default function Page() {
  const q = useQuery({ queryKey: ['evidence'], queryFn: () => api<{ evidence: { receiptId: string; receiptHash: string; chain: ChainKey; asset: string; txHash: string; verifiedAt: string }[] }>('evidence'), refetchInterval: 30_000 });
  return <main className="wrap grid gap-8 py-12 md:py-16"><div><h1>Published payments</h1><p className="mt-3 max-w-2xl text-lg text-soft">Real mainnet payouts that a business chose to publish. All other payments stay private and are not counted here.</p></div>
    {q.isPending ? <Loading what="transactions" /> : q.error ? <Notice tone="error">{explain(q.error)}</Notice> : q.data.evidence.length === 0 ? <div className="rounded-xl bg-panel px-6 py-14 text-center"><h2 className="text-xl!">Nothing published yet</h2><p className="mt-2 text-soft">Payouts appear here only after a real payment settles and its owner publishes it.</p></div> : <ul className="divide-y divide-line border-y border-line">{q.data.evidence.map((e) => <li key={e.receiptId} className="grid gap-2 py-5 md:grid-cols-[1fr_1fr_auto] md:items-center"><span><Tx chain={e.chain} hash={e.txHash} /><span className="block text-[15px] text-soft">{e.asset}, verified {moment(e.verifiedAt)}</span></span><span className="mono text-soft">{e.receiptHash}</span><Link className="font-semibold text-blue" href={`/verify?id=${e.receiptId}`}>Verify</Link></li>)}</ul>}</main>;
}
