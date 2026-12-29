'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { erc20Abi } from 'viem';
import { useReadContracts, useSwitchChain, useWriteContract } from 'wagmi';
import { BalancePanel } from '@/components/balance';
import { Gate } from '@/components/providers';
import { Field, Notice, Rows, Tx } from '@/components/ui';
import { exact, money } from '@/components/views';
import { useActiveWallet } from '@/components/wallet';
import { ASSETS, SOURCE_KEYS } from '@/lib/assets';
import { api, explain, moment } from '@/lib/client';
type Top = { id: string; asset: (typeof SOURCE_KEYS)[number]; amount: string; depositAddress: `0x${string}`; txHash: string | null; status: string; note: string | null; createdAt: string; expected?: string; refundFee?: string | null };
const WORD: Record<string, string> = { quoted: 'Not sent', submitted: 'On its way', credited: 'Added', refunded: 'Returned', failed: 'Needs attention' };
function Body({ me }: { me: `0x${string}` }) {
  const qc = useQueryClient(), wallet = useActiveWallet(), { mutateAsync: write } = useWriteContract(), { mutateAsync: switchChain } = useSwitchChain();
  const [asset, setAsset] = useState<(typeof SOURCE_KEYS)[number]>('usdt-bsc'), [amount, setAmount] = useState(''), [quote, setQuote] = useState<Top | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const pub = useReadContracts({ contracts: SOURCE_KEYS.map((k) => ({ address: ASSETS[k].contract, abi: erc20Abi, functionName: 'balanceOf' as const, args: [me] as const, chainId: 56 as const })) });
  const tops = useQuery({ queryKey: ['topups'], queryFn: () => api<{ topups: Top[] }>('topups'), refetchInterval: (q) => (q.state.data?.topups.some((t) => t.status === 'submitted') ? 5000 : false) });
  const run = async (f: () => Promise<void>) => { setBusy(true); setError(''); try { await f(); } catch (e) { setError(explain(e)); } setBusy(false); };
  const send = () => run(async () => {
    const w = await wallet.ensure(), t = quote!;
    if (wallet.chainId !== 56) await switchChain({ chainId: 56, connector: w.connector });
    // chainId makes the wallet refuse if it is on any other network.
    const hash = await write({ address: ASSETS[t.asset].contract, abi: erc20Abi, functionName: 'transfer', args: [t.depositAddress, BigInt(t.amount)], chainId: 56, ...w });
    sessionStorage.setItem(`topup:${t.id}`, hash); setQuote(null); setAmount('');
    await api(`topups/${t.id}`, { body: { txHash: hash } }); await qc.invalidateQueries({ queryKey: ['topups'] });
  });
  const pubOf = (k: (typeof SOURCE_KEYS)[number]) => pub.data?.[SOURCE_KEYS.indexOf(k)]?.result as bigint | undefined, low = quote && pubOf(quote.asset) !== undefined && pubOf(quote.asset)! < BigInt(quote.amount);
  return <div className="grid gap-8"><h1>Private balance</h1><div className="grid items-start gap-6 lg:grid-cols-[1.35fr_1fr]"><div className="grid gap-6">
    <section className="card"><BalancePanel /></section>
    <section className="card grid gap-5"><div><h2 className="text-xl!">Add funds from BNB Chain</h2><p className="mt-1 text-soft">Moves money from your public wallet into your own private balance.</p></div>
      {!quote ? <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void run(async () => setQuote(await api<Top>('topups', { body: { asset, amount } }))); }}>
        <Field label="Asset" hint={pubOf(asset) === undefined ? 'Reading your wallet balance…' : `In your wallet: ${money(String(pubOf(asset)), asset)}`}><select className="input" value={asset} onChange={(e) => setAsset(e.target.value as typeof asset)}>{SOURCE_KEYS.map((k) => <option key={k} value={k}>{ASSETS[k].symbol}</option>)}</select></Field>
        <Field label="Amount"><input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required autoComplete="off" /></Field><button className="btn sm:justify-self-start" disabled={busy}>{busy ? 'Preparing…' : 'Review top-up'}</button></form> :
        <div className="grid gap-5"><Rows rows={[['Leaves your wallet', exact(quote.amount, quote.asset)], ['Added to your private balance', `about ${money(quote.expected ?? quote.amount, quote.asset)}`], ['Network', 'BNB Chain'], ['Deposit address', <span key="d" className="mono">{quote.depositAddress}</span>], ['Gas', 'Paid in BNB, shown by your wallet'], ...(quote.refundFee ? [['Fee if it is returned', money(quote.refundFee, quote.asset)] as [string, string]] : [])]} />{low && <Notice tone="warn">Your wallet does not hold enough {ASSETS[quote.asset].symbol}.</Notice>}<div className="flex flex-wrap gap-3"><button className="btn" disabled={busy || Boolean(low)} onClick={send}>{busy ? 'Check your wallet…' : `Send ${money(quote.amount, quote.asset)}`}</button><button className="btn alt" disabled={busy} onClick={() => setQuote(null)}>Back</button></div></div>}
      {error && <Notice tone="error">{error}</Notice>}</section>
    {Boolean(tops.data?.topups.length) && <section className="card"><h2 className="mb-3 text-xl!">Top-ups</h2><ul className="divide-y divide-line">{tops.data!.topups.map((t) => <li key={t.id} className="flex justify-between gap-4 py-3"><span><b className="num">{money(t.amount, t.asset)}</b><span className="block text-[15px] text-soft">{moment(t.createdAt)}{t.note ? `. ${t.note}` : ''}</span></span><span className="text-right"><span className="badge">{WORD[t.status]}</span>{t.txHash && <span className="mt-1 block"><Tx chain="bsc" hash={t.txHash} /></span>}</span></li>)}</ul></section>}
  </div><aside className="rounded-xl bg-violet-pale p-6 text-[15px]"><h2 className="text-lg!">Keep top-ups and payments apart</h2><p className="mt-3">A top-up is public: anyone can see your wallet send this amount. Payments from the private balance are not linked to it on any public chain.</p><p className="mt-3">Someone can still guess the link if you add 8,000 and a supplier receives 8,000 a minute later. To avoid that:</p><ul className="mt-2 grid list-disc gap-1.5 pl-5"><li>Add more than one invoice needs.</li><li>Use round amounts.</li><li>Add funds days before you pay.</li></ul><p className="mt-3">The balance belongs to your wallet. QuietInvoice cannot spend it.</p></aside></div></div>;
}
export default function Page() { return <Gate title="Sign in to see your balance" why="Your private balance is held by your own wallet on NEAR Confidential Intents.">{(a) => <Body me={a as `0x${string}`} />}</Gate>; }
