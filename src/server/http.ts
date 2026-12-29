import { NextResponse, type NextRequest } from 'next/server';
import { ZodError } from 'zod';
import { AppError } from './errors';
import { config } from './config';
import { hashToken } from './crypto';

const buckets = new Map<string, { n: number; reset: number }>();
/** Fixed window, per process. Enough for one instance; move to shared storage before scaling out. */
export function rateLimit(key: string, limit: number, windowMs = 60_000) {
  const now = Date.now();
  if (buckets.size > 10_000) for (const [k, b] of buckets) if (b.reset < now) buckets.delete(k);
  const b = buckets.get(key);
  if (!b || b.reset < now) return void buckets.set(key, { n: 1, reset: now + windowMs });
  if (++b.n > limit) throw new AppError(429, 'rate_limited', 'Too many requests. Try again in a minute.');
}
// The hosting proxy appends the address it saw, so the last entry is the one a client cannot forge.
// Render sits behind Cloudflare, which sets cf-connecting-ip itself and refuses requests that try to supply it.
export function clientIp(req: NextRequest) {
  const hops = req.headers.get('x-forwarded-for')?.split(',').map((h) => h.trim()) ?? [], cf = process.env.RENDER ? req.headers.get('cf-connecting-ip') : null;
  if (process.env.RENDER && !logged) { logged = true; console.log(JSON.stringify({ level: 'info', type: 'proxy_shape', hops: hops.length, cf: Boolean(cf), cfIsLast: cf === hops.at(-1), cfIsFirst: cf === hops[0] })); }
  return cf || hops.at(-1) || 'local';
}
let logged = false;

type Handler<P> = (req: NextRequest, params: P) => Promise<unknown>;
export function route<P = Record<string, never>>(fn: Handler<P>, opts: { limit?: number } = {}) {
  return async (req: NextRequest, ctx: { params: Promise<P> }) => {
    try {
      const write = !['GET', 'HEAD'].includes(req.method);
      if (write && req.headers.get('origin') !== config().APP_ORIGIN) throw new AppError(403, 'bad_origin', 'Request blocked');
      rateLimit(`${hashToken(clientIp(req))}:${write ? 'w' : 'r'}:${write ? req.nextUrl.pathname.split('/')[2] : ''}`, opts.limit ?? (write ? 40 : 300));
      const out = await fn(req, await ctx.params);
      if (out instanceof Response) return out;
      return NextResponse.json(out ?? { ok: true }, { headers: { 'cache-control': 'no-store' } });
    } catch (e) {
      return failure(e);
    }
  };
}
export function failure(e: unknown) {
  const send = (status: number, code: string, message: string, fields?: Record<string, string>) =>
    NextResponse.json({ error: { code, message, fields } }, { status, headers: { 'cache-control': 'no-store' } });
  if (e instanceof AppError) return send(e.status, e.code, e.message, e.fields);
  if (e instanceof ZodError) {
    const fields = Object.fromEntries(e.issues.map((i) => [i.path.join('.'), i.message]));
    return send(400, 'invalid', e.issues[0]?.message ?? 'Check the form', fields);
  }
  // Type only: messages can carry invoice data.
  console.error(JSON.stringify({ level: 'error', type: e instanceof Error ? e.name : 'unknown', code: (e as { code?: string })?.code, at: new Date().toISOString() }));
  return send(500, 'internal', 'Something went wrong on our side');
}
export async function body(req: NextRequest, max = 20_000): Promise<unknown> {
  const text = await req.text();
  if (text.length > max) throw new AppError(413, 'too_large', 'Request is too large');
  try { return JSON.parse(text); } catch { throw new AppError(400, 'bad_json', 'Request is not valid JSON'); }
}
export const fileResponse = (f: { mime: string; name: string; body: Buffer }) =>
  new Response(new Uint8Array(f.body), { headers: { 'content-type': f.mime, 'content-disposition': `attachment; filename="${f.name}"`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
