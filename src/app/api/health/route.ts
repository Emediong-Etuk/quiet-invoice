import { pool } from '@/server/db';
export const dynamic = 'force-dynamic';
export async function GET() {
  try { await pool().query('SELECT 1'); return Response.json({ ok: true }, { headers: { 'cache-control': 'no-store' } }); }
  catch { return Response.json({ ok: false }, { status: 503 }); }
}
