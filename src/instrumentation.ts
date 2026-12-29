/** Finishes payments even when nobody has the page open. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || !process.env.DATABASE_URL) return;
  const { backgroundTick } = await import('./server/payments');
  const g = globalThis as { __qi_timer?: ReturnType<typeof setInterval> };
  g.__qi_timer ??= setInterval(() => void backgroundTick().catch(() => console.error(JSON.stringify({ level: 'error', type: 'reconcile' }))), 20_000);
}
