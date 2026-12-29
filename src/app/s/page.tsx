'use client';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Loading, Notice } from '@/components/ui';
import { SupplierView, type SupplierInvoice } from '@/components/supplier-view';
import { api, download, explain } from '@/lib/client';
import { isInFlight } from '@/lib/state';
export default function Page() {
  const [token, setToken] = useState<string | null>(null), [error, setError] = useState('');
  // The secret stays in the part of the link that browsers never send to a server.
  useEffect(() => { const read = () => setToken(location.hash.slice(1)); read(); addEventListener('hashchange', read); return () => removeEventListener('hashchange', read); }, []);
  const headers = { 'x-invoice-token': token ?? '' };
  const q = useQuery({ queryKey: ['supplier', token], enabled: Boolean(token), retry: false, queryFn: () => api<SupplierInvoice>('supplier', { headers }), refetchInterval: (s) => (s.state.data && isInFlight(s.state.data.status) ? 5000 : 30_000) });
  const confirm = async () => { setError(''); try { await api('supplier', { headers, body: { commitment: q.data!.commitment } }); } catch (e) { setError(explain(e)); } await q.refetch(); };
  const getDoc = async () => { const r = await fetch('/api/supplier/document', { headers }); if (r.ok) download(q.data!.document!.name, await r.blob(), q.data!.document!.mime); else setError('The document could not be downloaded.'); };
  return <main className="wrap py-10 md:py-14"><div className="mx-auto max-w-3xl">{token === '' || q.error ? <Notice tone="error">This invoice link is not valid. It may have expired or been revoked. Ask the business for a new one.</Notice> : !q.data ? <Loading what="invoice" /> : <><SupplierView v={q.data} onConfirm={confirm} onDocument={getDoc} />{error && <div className="mt-4"><Notice tone="error">{error}</Notice></div>}</>}</div></main>;
}
