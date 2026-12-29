'use client';
import Link from 'next/link';
import { use, useEffect, useState } from 'react';
import { useSignMessage } from 'wagmi';
import { BalancePanel, useBalance } from '@/components/balance';
import { Gate } from '@/components/providers';
import { Loading, Notice, Rows, StatusBadge } from '@/components/ui';
import { useInvoice, type Payment } from '@/components/use-invoice';
import { useActiveWallet } from '@/components/wallet';
import { exact, money, Tracker } from '@/components/views';
import { ASSETS, CHAINS } from '@/lib/assets';
import { api, explain } from '@/lib/client';
import { assertPaymentPayload } from '@/lib/intent';
import { isInFlight, isPayable } from '@/lib/state';

function Countdown({ until, onEnd }: { until: string; onEnd: () => void }) {
  const [left, set] = useState(() => Date.parse(until) - Date.now());
  useEffect(() => { const t = setInterval(() => { const l = Date.parse(until) - Date.now(); set(l); if (l <= 0) { clearInterval(t); onEnd(); } }, 1000); return () => clearInterval(t); }, [until]); // eslint-disable-line
  const s = Math.max(0, Math.ceil(left / 1000));
  return <span className="num">{Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}</span>;
}
function Body({ id, me }: { id: string; me: string }) {
  const q = useInvoice(id), balance = useBalance(), wallet = useActiveWallet(), { mutateAsync: sign } = useSignMessage();
  const [quote, setQuote] = useState<Payment | null>(null), [busy, setBusy] = useState(''), [error, setError] = useState(''), [expired, setExpired] = useState(false);
  if (q.isPending) return <Loading what="payment" />;
  if (!q.data) return <Notice tone="error">{explain(q.error)}</Notice>;
  const { invoice: i, payment } = q.data, src = ASSETS[i.source], dst = ASSETS[i.destination];
  const have = balance.data?.locked === false ? BigInt(balance.data.balances.find((b) => b.asset === i.source)?.available ?? '0') : null, shortOf = quote && have !== null && have < BigInt(quote.amountIn);
  const run = async (name: string, f: () => Promise<void>) => { setBusy(name); setError(''); try { await f(); } catch (e) { setError(e instanceof Error && e.message.startsWith('Signing request') ? e.message : explain(e)); } setBusy(''); };
  const getQuote = () => run('quote', async () => { setQuote(await api<Payment>(`invoices/${id}/quote`, { body: { idempotencyKey: crypto.randomUUID() } })); setExpired(false); });
  const pay = () => run('pay', async () => {
    const w = await wallet.ensure(), p = await api<{ payload: string; check: { depositAddress: string } }>(`invoices/${id}/prepare`, { body: { paymentId: quote!.id } });
    // Checked again here, so a compromised response cannot change what the wallet signs.
    assertPaymentPayload(p.payload, { signer: me, depositAddress: p.check.depositAddress, assetId: src.assetId, amountIn: quote!.amountIn });
    const signature = await sign({ message: p.payload, ...w });
    try { await api(`invoices/${id}/submit`, { body: { paymentId: quote!.id, signature } }); } finally { setQuote(null); await q.refetch(); }
  });
  return <div className="mx-auto grid max-w-3xl gap-6">
    <div><Link href={`/invoices/${id}`} className="font-medium text-blue">Back to invoice</Link><h1 className="mt-2">{isPayable(i.status) ? `Pay ${i.supplierName}` : 'Payment'}</h1><p className="mt-3 flex items-center gap-3 text-soft"><StatusBadge status={i.status} />{i.reference}</p></div>
    {isPayable(i.status) ? <>
      <section className="card grid gap-3"><BalancePanel only={i.source} /><Link className="font-semibold text-blue" href="/balance">Add funds</Link></section>
      <section className="card grid gap-5"><Rows rows={[['Supplier receives', <b key="a" className="num text-xl">{exact(i.amount, i.destination)}</b>], ['On', CHAINS[dst.chain].name], ['At address', <span key="b" className="mono">{i.supplierAddress}</span>],
        ...(quote ? [['Leaves your private balance', `up to ${money(quote.amountIn, i.source)}`], ['Expected cost', `about ${money(quote.minAmountIn, i.source)}; the rest comes back`], ...(quote.withdrawFee ? [['Payout network fee, included', exact(quote.withdrawFee, i.destination)]] : []), ['Rate', `1 ${dst.symbol} = ${(Number(quote.minAmountIn) / 10 ** src.decimals / (Number(quote.amountOut) / 10 ** dst.decimals)).toFixed(4)} ${src.symbol}`], ['Usual time', `${quote.timeEstimate} seconds`], ['Mode', 'Confidential'], ['Quote valid for', expired ? 'Expired' : <Countdown key="c" until={quote.expiresAt} onEnd={() => setExpired(true)} />]] as [string, React.ReactNode][] : [])]} />
        {!i.supplierConfirmedAt && <Notice tone="warn">The supplier has not confirmed this address. Check it with them before paying: a payment cannot be reversed.</Notice>}
        {shortOf && <Notice tone="warn">Your private balance is too low for this payment. <Link className="underline" href="/balance">Add funds</Link>, ideally more than this invoice and well before paying it.</Notice>}
        {quote && have === null && (balance.error ? <Notice tone="warn">We could not read your private balance. If it is below {money(quote.amountIn, i.source)}, this payment will fail and the invoice stays locked for about three days.</Notice> : <Notice>Show your private balance above before signing, so we can check that it covers this payment.</Notice>)}
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex flex-wrap gap-3">{!quote || expired ? <button className="btn" disabled={Boolean(busy)} onClick={getQuote}>{busy ? 'Getting a quote…' : 'Get confidential quote'}</button> : <><button className="btn" disabled={Boolean(busy) || Boolean(shortOf) || (have === null && !balance.error)} onClick={pay}>{busy === 'pay' ? 'Check your wallet…' : `Sign and pay ${money(i.amount, i.destination)}`}</button><button className="btn alt" disabled={Boolean(busy)} onClick={getQuote}>New quote</button></>}</div>
        <p className="hint">Your wallet shows a message to sign, not a transaction, and no gas is charged. Anyone can later see that this address received this amount, but not that it came from you.</p></section>
    </> : <section className="card grid gap-5">{isInFlight(i.status) && <Notice>Safe to close this page. We keep checking until the supplier is paid or the money comes back.</Notice>}{error && <Notice tone="error">{error}</Notice>}
      {isInFlight(i.status) || i.status === 'SETTLED' ? <Tracker status={i.status} note={payment?.note} /> : <Notice tone="warn">{i.status === 'REFUNDED' ? 'The payment was returned to your private balance. The supplier has not been paid.' : i.status === 'FAILED' ? 'NEAR Intents reported a failure. The invoice reopens once your signature expires, about three days after signing.' : 'This invoice cannot be paid in its current state.'}</Notice>}
      {i.status === 'SETTLED' && <Link className="btn justify-self-start" href={`/receipts/${id}`}>View receipt</Link>}</section>}
  </div>;
}
export default function Page({ params }: { params: Promise<{ id: string }> }) { const { id } = use(params); return <Gate title="Sign in to pay" why="You approve every payment in your own wallet.">{(me) => <Body id={id} me={me} />}</Gate>; }
