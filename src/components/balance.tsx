'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSignMessage } from 'wagmi';
import type { AssetKey } from '@/lib/assets';
import { api, explain } from '@/lib/client';
import { Notice } from './ui';
import { money } from './views';
import { useActiveWallet } from './wallet';
type B = { locked: true; payload: string } | { locked: false; balances: { asset: AssetKey; available: string }[] };
export const useBalance = () => useQuery({ queryKey: ['balance'], queryFn: () => api<B>('balance'), refetchInterval: (q) => (q.state.data?.locked === false ? 15_000 : false) });
export function BalancePanel({ only }: { only?: AssetKey }) {
  const q = useBalance(), qc = useQueryClient(), wallet = useActiveWallet(), { mutateAsync: sign } = useSignMessage(), [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function unlock() {
    setBusy(true); setError('');
    try {
      const w = await wallet.ensure(), f = await api<B>('balance'); // fresh: the proof is valid for five minutes
      if (f.locked) qc.setQueryData(['balance'], await api<B>('balance', { body: { payload: f.payload, signature: await sign({ message: f.payload, ...w }) } })); else qc.setQueryData(['balance'], f);
    } catch (e) { setError(explain(e)); }
    setBusy(false);
  }
  if (q.isPending) return <div className="pulse h-20 rounded-lg bg-panel" />;
  return <div className="grid gap-3">{q.data && !q.data.locked ? <dl className="flex flex-wrap gap-x-12 gap-y-3">{q.data.balances.filter((b) => !only || b.asset === only).map((b) => <div key={b.asset}><dt className="text-[15px] text-soft">Private {b.asset.startsWith('usdt') ? 'USDT' : 'USDC'}</dt><dd className="num text-3xl font-semibold tracking-tight">{money(b.available, b.asset)}</dd></div>)}</dl> :
    <><p className="text-soft">Only your wallet can reveal this balance. Sign a free message to see it for 15 minutes.</p><button className="btn alt justify-self-start" onClick={unlock} disabled={busy}>{busy ? 'Check your wallet…' : 'Show private balance'}</button></>}
    {(error || q.error) && <Notice tone="error">{error || explain(q.error)}</Notice>}</div>;
}
