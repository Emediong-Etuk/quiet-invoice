'use client';
import { useEffect, useState } from 'react';
import { createPublicClient, http, type Hex } from 'viem';
import { Field, Notice, Rows, Tx } from '@/components/ui';
import { CHAINS, type ChainKey } from '@/lib/assets';
import { api, ApiError, explain, moment } from '@/lib/client';
import { verifyTransfer } from '@/lib/evidence';
import { formatAmount } from '@/lib/money';
import { checkReceiptFile } from '@/lib/receipt';
type Public = { receiptId: string; receiptHash: string; integrity: boolean; settlement: 'confirmed' | 'not_confirmed' | 'unavailable'; verifiedAt: string; checkedAt: string; published: boolean; transaction: { chain: ChainKey; hash: string } | null };
type Own = { ok: boolean; rows: [string, React.ReactNode][]; note: string };
const RPC: Record<ChainKey, string> = { bsc: 'https://bsc-dataseed.bnbchain.org', base: 'https://mainnet.base.org', arbitrum: 'https://arb1.arbitrum.io/rpc' };
export default function Page() {
  const [id, setId] = useState(''), [res, setRes] = useState<Public | null>(null), [own, setOwn] = useState<Own | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const run = async (f: () => Promise<void>) => { setBusy(true); setError(''); setRes(null); setOwn(null); try { await f(); } catch (e) { setError(e instanceof ApiError && e.code === 'not_found' ? 'No settled payment has this receipt ID.' : explain(e)); } setBusy(false); };
  const lookup = (v: string) => run(async () => setRes(await api<Public>(`verify/${encodeURIComponent(v.trim())}`)));
  useEffect(() => { const v = new URLSearchParams(location.search).get('id'); if (v) { setId(v); void lookup(v); } }, []); // eslint-disable-line
  const file = (f: File) => run(async () => {
    const c = await checkReceiptFile(JSON.parse(await f.text().catch(() => '')) as unknown).catch(() => null);
    if (!c?.ok) return setOwn({ ok: false, rows: [], note: 'This is not an unchanged QuietInvoice receipt. Its contents do not match its fingerprint.' });
    const r = c.receipt, chain = (Object.keys(CHAINS) as ChainKey[]).find((k) => CHAINS[k].id === r.destination.chainId);
    if (!chain) return setOwn({ ok: false, rows: [], note: 'The receipt names an unknown network.' });
    const [ev, reg] = await Promise.all([
      verifyTransfer(createPublicClient({ transport: http(RPC[chain]) }), r.destinationTxHash as Hex, { token: r.destination.contract as Hex, recipient: r.recipient as Hex, minimum: BigInt(r.minimumRequired), confirmations: 1 }),
      api<Public>(`verify/${encodeURIComponent(r.receiptId)}`).catch(() => null),
    ]);
    const issued = reg?.receiptHash === c.hash, amount = ev.ok && ev.amount.toString() === r.amountReceived;
    setOwn({ ok: amount && issued, note: !ev.ok ? ev.reason : !amount ? 'The amount on the network differs from the receipt.' : !issued ? 'The payout is real, but QuietInvoice has no matching receipt on record.' : 'The receipt is unchanged, was issued here, and the payout is on the supplier’s network.',
      rows: [['Fingerprint', 'Matches the contents'], ['Issued by QuietInvoice', issued ? 'Yes' : 'No record'], ['Payout found', amount ? `${formatAmount(r.amountReceived, r.destination.decimals)} ${r.destination.symbol} on ${r.destination.network}` : 'No'], ['Transaction', <Tx key="t" chain={chain} hash={r.destinationTxHash} />], ['Private step', 'Cannot be checked publicly']] });
  });
  return <main className="wrap grid gap-8 py-12 md:py-16"><div><h1>Verify a payment</h1><p className="mt-3 max-w-2xl text-lg text-soft">Check that a receipt is genuine and that the supplier was paid. No account needed.</p></div>
    <div className="grid items-start gap-6 md:grid-cols-2"><form className="card grid gap-4" onSubmit={(e) => { e.preventDefault(); void lookup(id); }}><h2 className="text-xl!">With a receipt ID</h2><Field label="Receipt ID" hint="Shows whether the payment settled, without the invoice details."><input className="input mono" value={id} onChange={(e) => setId(e.target.value)} required autoComplete="off" spellCheck={false} /></Field><button className="btn justify-self-start" disabled={busy}>Verify</button></form>
      <section className="card grid gap-4"><h2 className="text-xl!">With a receipt file</h2><p className="hint">The strongest check. Your browser recalculates the fingerprint and reads the payout from the network itself. The file is not uploaded; only its receipt ID is looked up.</p><label className="btn alt justify-self-start">Choose receipt file<input type="file" accept="application/json,.json" className="sr-only" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void file(f); e.target.value = ''; }} /></label></section></div>
    <div aria-live="polite" className="grid gap-5">{busy && <p className="pulse text-soft">Checking the network…</p>}{error && <Notice tone="error">{error}</Notice>}
      {res && <section className="card grid gap-4" data-testid="verify-result"><Notice tone={res.integrity && res.settlement === 'confirmed' ? 'ok' : res.settlement === 'unavailable' && res.integrity ? 'warn' : 'error'}>{!res.integrity ? 'The stored receipt does not match its fingerprint. Do not rely on it.' : res.settlement === 'confirmed' ? 'Settled. The payout is on the supplier’s network.' : res.settlement === 'unavailable' ? 'We could not reach the supplier’s network. Try again shortly.' : 'The payout could not be confirmed on the supplier’s network.'}</Notice>
        <Rows rows={[['Receipt fingerprint', <span key="h" className="mono">{res.receiptHash}</span>], ['Contents match fingerprint', res.integrity ? 'Yes' : 'No'], ['First verified', moment(res.verifiedAt)], ['Checked again', moment(res.checkedAt)], ['Payout transaction', res.transaction ? <Tx key="t" chain={res.transaction.chain} hash={res.transaction.hash} /> : 'Not published by the business']]} /><p className="hint">Kept private: the parties, the invoice, the amount and what it was for. This check relies on our server. For one that does not, use the receipt file.</p></section>}
      {own && <section className="card grid gap-4"><Notice tone={own.ok ? 'ok' : 'error'}>{own.note}</Notice>{own.rows.length > 0 && <Rows rows={own.rows} />}</section>}</div></main>;
}
