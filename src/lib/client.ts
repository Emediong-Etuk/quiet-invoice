export class ApiError extends Error { constructor(m: string, public code: string, public fields: Record<string, string> = {}) { super(m); } }
export async function api<T>(path: string, o: { method?: string; body?: unknown; headers?: Record<string, string>; form?: FormData } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/${path}`, { method: o.method ?? (o.body !== undefined || o.form ? 'POST' : 'GET'), headers: { ...(o.form ? {} : { 'content-type': 'application/json' }), ...o.headers }, body: o.form ?? (o.body === undefined ? undefined : JSON.stringify(o.body)) });
  } catch { throw new ApiError('You appear to be offline. Check your connection and try again.', 'offline'); }
  const j = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(j?.error?.message ?? 'Something went wrong', j?.error?.code ?? 'unknown', j?.error?.fields);
  return j as T;
}
/** Wallet and API errors in words a person can act on. */
export function explain(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  const x = e as { name?: string; shortMessage?: string; message?: string };
  if (/UserRejected/.test(x.name ?? '') || /reject|denied/i.test(x.message ?? '')) return 'You declined the request in your wallet. Nothing was sent.';
  if (/insufficient funds/i.test(x.message ?? '')) return 'Your wallet needs a little more BNB to pay for gas. Nothing was sent.';
  return x.shortMessage ?? 'Something went wrong. Nothing more was sent.';
}
export function download(name: string, content: BlobPart, type = 'application/json') {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([content], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
export const moment = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export const short = (s: string) => `${s.slice(0, 6)}…${s.slice(-4)}`;
