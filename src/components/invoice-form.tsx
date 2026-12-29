'use client';
import { useState, type FormEvent } from 'react';
import { ASSETS, DESTINATION_KEYS, label, SOURCE_KEYS, type AssetKey } from '@/lib/assets';
import { api, ApiError, explain } from '@/lib/client';
import { formatAmount } from '@/lib/money';
import { invoiceInput } from '@/lib/schema';
import { Field, Notice } from './ui';
import type { Inv } from './views';

const local = (iso: string) => { const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };
const plain = (v: string, k: AssetKey) => formatAmount(v, ASSETS[k].decimals).replaceAll(',', '');
export function InvoiceForm({ existing, onDone, sample = false }: { existing?: Inv; onDone: (id: string) => void; sample?: boolean }) {
  const [f, setF] = useState(() => ({
    reference: existing?.reference ?? '', supplierName: existing?.supplierName ?? '', supplierAddress: existing?.supplierAddress ?? '', source: existing?.source ?? 'usdt-bsc', destination: existing?.destination ?? 'usdc-base',
    amount: existing ? plain(existing.amount, existing.destination) : '', minimum: existing ? plain(existing.minimum, existing.destination) : '', dueAt: existing ? local(existing.dueAt) : '', description: existing?.description ?? '',
  }));
  const [file, setFile] = useState<File | null>(null), [errors, setErrors] = useState<Record<string, string>>({}), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const bind = (k: keyof typeof f) => ({ value: f[k], 'aria-invalid': Boolean(errors[k]), className: 'input', onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }) });
  async function save(draft: boolean) {
    setErrors({}); setError('');
    const data = { ...f, minimum: f.minimum || f.amount, dueAt: f.dueAt ? new Date(f.dueAt).toISOString() : '' }, check = invoiceInput.safeParse(data);
    if (!check.success) { setErrors(Object.fromEntries(check.error.issues.map((i) => [i.path.join('.'), i.path[0] === 'dueAt' && !f.dueAt ? 'Choose a date' : i.message]))); return; }
    if (sample) return onDone('');
    setBusy(true);
    try {
      const id = existing ? (await api(`invoices/${existing.id}`, { method: 'PUT', body: data }), existing.id) : (await api<{ id: string }>('invoices', { body: data, headers: draft ? { 'x-draft': '1' } : {} })).id;
      if (file) { const form = new FormData(); form.set('file', file); try { await api(`invoices/${id}/document`, { form }); } catch (e) { alert(`The invoice was saved, but the file was not: ${explain(e)}`); } }
      onDone(id);
    } catch (e) { if (e instanceof ApiError) setErrors(e.fields); setError(explain(e)); setBusy(false); }
  }
  const sym = ASSETS[f.destination as AssetKey].symbol;
  return (
    <form noValidate className="grid gap-9" data-tour="form" onSubmit={(e: FormEvent) => { e.preventDefault(); void save(false); }}>
      <fieldset className="grid gap-5 md:grid-cols-2"><legend className="mb-4 text-lg font-semibold">Supplier</legend>
        <Field label="Supplier name" error={errors.supplierName}><input {...bind('supplierName')} autoComplete="off" /></Field>
        <Field label="Invoice reference" error={errors.reference} hint="Only you and people you share with see this."><input {...bind('reference')} autoComplete="off" /></Field>
        <div className="md:col-span-2"><Field label="Supplier wallet address" error={errors.supplierAddress} hint="Copy it from the supplier directly. Payments to a wrong address cannot be recovered."><input {...bind('supplierAddress')} spellCheck={false} autoComplete="off" placeholder="0x…" /></Field></div>
      </fieldset>
      <fieldset className="grid gap-5 md:grid-cols-2"><legend className="mb-4 text-lg font-semibold">Payment</legend>
        <Field label="Supplier receives"><select {...bind('destination')}>{DESTINATION_KEYS.map((k) => <option key={k} value={k}>{label(k)}</option>)}</select></Field>
        <Field label="You pay with" hint="Taken from your private balance."><select {...bind('source')}>{SOURCE_KEYS.map((k) => <option key={k} value={k}>{label(k)}</option>)}</select></Field>
        <Field label={`Invoice amount (${sym})`} error={errors.amount}><input {...bind('amount')} inputMode="decimal" autoComplete="off" /></Field>
        <Field label={`Never settle below (${sym})`} error={errors.minimum} hint="Leave empty to require the full amount."><input {...bind('minimum')} inputMode="decimal" autoComplete="off" /></Field>
        <Field label="Pay by" error={errors.dueAt}><input type="datetime-local" {...bind('dueAt')} /></Field>
      </fieldset>
      <fieldset className="grid gap-5"><legend className="mb-4 text-lg font-semibold">Details</legend>
        <Field label="Note (optional)" error={errors.description}><textarea rows={3} {...bind('description')} /></Field>
        <Field label="Supporting document (optional)" hint="PDF, PNG or JPEG, up to 2 MB. Encrypted before it is stored."><input type="file" accept="application/pdf,image/png,image/jpeg" className="input" onChange={(e) => setFile(e.target.files?.[0] ?? null)} disabled={sample} /></Field>
      </fieldset>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex flex-wrap gap-3"><button className="btn" disabled={busy}>{busy ? 'Saving…' : existing ? 'Save changes' : 'Create invoice'}</button>{!existing && !sample && <button type="button" className="btn alt" disabled={busy} onClick={() => save(true)}>Save as draft</button>}</div>
    </form>
  );
}
