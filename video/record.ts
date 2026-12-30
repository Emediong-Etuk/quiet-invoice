/**
 * Films every scene and builds the video. Moves no funds: the wallet is random and empty, and declines transactions.
 *   tsx video/record.ts <pitch|technical> <audio dir> <out dir> [scene,scene]
 * Code is read from the repository and app footage from the hosted site, so neither can drift from the product.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium, type Page } from '@playwright/test';
import { signIn, useWallet } from '../tests/e2e/wallet';
import { checkReceiptFile, hashReceipt } from '../src/lib/receipt';
import { sampleReceipt } from '../src/lib/sample';
import { STATUSES, STATUS_LABEL } from '../src/lib/state';

const [name, audio, out, only] = process.argv.slice(2) as [string, string, string, string?];
const APP = process.env.BASE_URL ?? 'https://quietinvoice-r4i4.onrender.com', ROOT = resolve(import.meta.dirname, '..');
const timings = JSON.parse(readFileSync(join(audio, `${name}.json`), 'utf8')) as { id: string; length: number; cues: number[] }[];
const LIVE = 'Live app, with an empty test wallet', SAMPLE = 'Sample data';
type At = (n: number, plus?: number) => Promise<void>;
interface Scene { live?: boolean; prep: (p: Page) => Promise<void>; run: (p: Page, at: At, ms: number) => Promise<void> }

const ZOOM = 1.5;
async function chrome(p: Page, label?: string) {
  await p.evaluate(([z, l]) => {
    document.documentElement.style.zoom = String(z); document.documentElement.style.scrollbarWidth = 'none';
    document.querySelectorAll('.vx').forEach((e) => e.remove());
    const add = (html: string, css: string) => { const d = document.createElement('div'); d.className = 'vx'; d.innerHTML = html; d.style.cssText = `position:fixed;z-index:99999;pointer-events:none;zoom:${1 / Number(z)};${css}`; document.body.append(d); return d; };
    if (l) add(String(l), 'left:50%;transform:translateX(-50%);margin-left:250px;top:18px;background:#101114;color:#fff;font:600 25px var(--font-sans);padding:12px 22px;border-radius:10px;white-space:nowrap');
    const c = add('<svg width="40" height="40" viewBox="0 0 24 24"><path d="M4 2l15 11.5-6.8.9L8.500 21z" fill="#101114" stroke="#fff" stroke-width="1.600"/></svg>', 'left:960px;top:980px;opacity:0');
    addEventListener('mousemove', (e) => { const r = e as MouseEvent & { __x?: number }; c.style.opacity = '1'; c.style.left = `${r.clientX}px`; c.style.top = `${r.clientY}px`; }, true);
  }, [ZOOM, label ?? ''] as const);
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let pos = { x: 960, y: 700 };
async function glide(p: Page, loc: ReturnType<Page['locator']>) {
  const b = (await loc.boundingBox())!, to = { x: b.x + Math.min(b.width / 2, 260), y: b.y + b.height / 2 }, n = 26;
  for (let i = 1; i <= n; i++) { const e = 1 - (1 - i / n) ** 3; await p.mouse.move(pos.x + (to.x - pos.x) * e, pos.y + (to.y - pos.y) * e); await wait(14); }
  pos = to;
}
const click = async (p: Page, loc: ReturnType<Page['locator']>) => { await glide(p, loc); await wait(120); await p.mouse.down(); await wait(50); await p.mouse.up(); };
const type = async (p: Page, label: string, text: string, delay = 38) => { const l = p.getByLabel(label); await click(p, l); await p.keyboard.type(text, { delay }); };
const scroll = (p: Page, sel: string, ms = 900, top = 150) => p.evaluate(async ([s, ms, top]) => {
  const e = document.querySelector(s as string)!, from = scrollY, to = Math.max(0, from + (e.getBoundingClientRect().top - Number(top)) / 1), t0 = performance.now();
  await new Promise<void>((done) => { const f = (t: number) => { const k = Math.min(1, (t - t0) / Number(ms)), q = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2; scrollTo(0, from + (to - from) * q); if (k < 1) requestAnimationFrame(f); else done(); }; requestAnimationFrame(f); });
}, [sel, ms, top] as const);

const cue = (p: Page, n: number | string) => p.evaluate((n) => (window as never as { cue: (n: unknown) => void }).cue(n), n);
const slide = (id: string, data?: unknown, extra?: (p: Page, at: At) => Promise<void>): Scene => ({
  prep: async (p) => { await p.goto(`file://${ROOT}/video/slides.html`); await p.evaluate(([i, d]) => (window as never as { show: (i: unknown, d: unknown) => void }).show(i, d), [id, data ?? null] as const); await p.evaluate(async () => { await document.fonts.ready; (window as never as { fit: () => void }).fit(); }); },
  run: async (p, at) => { if (extra) return extra(p, at); for (let n = 0; n < 4; n++) { await at(n); await cue(p, n); } },
});
/** Lines between two markers of a real file. `hi` names, per narration line, the text whose lines light up. */
function code(file: string, from: string, to: string, hi: string[][], skip: string[] = []): Scene {
  const all = readFileSync(join(ROOT, file), 'utf8').split('\n'), a = all.findIndex((l) => l.includes(from)), b = all.findIndex((l, i) => i >= a && l.includes(to));
  if (a < 0 || b < 0) throw new Error(`${file}: excerpt not found`);
  const lines = all.slice(a, b + 1).map((t, i) => [a + 1 + i, t] as const).filter(([, t]) => !skip.some((s) => t.includes(s)));
  const nums = hi.map((h) => h.flatMap((s) => { const f = lines.filter(([, t]) => t.includes(s)); if (!f.length) throw new Error(`${file}: "${s}" not in excerpt`); return f.map(([n]) => n); }));
  return slide('code', { file, lines, hi: nums });
}
const preview = (tab: string) => async (p: Page) => { await p.goto(`${APP}/preview#${tab}`); await p.waitForLoadState('networkidle'); await chrome(p, SAMPLE); };
const tab = async (p: Page, n: string) => { await scroll(p, 'main', 450, 400); return click(p, p.getByRole('navigation', { name: 'Sample screens' }).getByRole('button', { name: n, exact: true })); };
const SUPPLIER = '0x2B5AD5c4795c026514f8317c7a215E218DcCD6cF';
async function fillInvoice(p: Page) {
  await p.getByLabel('Supplier name').fill('Test Supplier'); await p.getByLabel('Invoice reference').fill('DEMO-1'); await p.getByLabel('Supplier wallet address').fill(SUPPLIER);
  await p.getByLabel('Invoice amount (USDC)').fill('5'); await p.getByLabel('Pay by').fill('2027-02-01T10:00'); await p.getByRole('button', { name: 'Create invoice' }).click(); await p.getByRole('link', { name: 'Pay invoice' }).click(); await p.getByRole('button', { name: 'Get confidential quote' }).waitFor();
}
/** A sample receipt with a correct fingerprint, then one digit of the amount changed. */
async function editedReceipt() {
  const r = { ...sampleReceipt.receipt, salt: 'a'.repeat(64), invoiceCommitment: 'b'.repeat(64), destinationTxHash: `0x${'c'.repeat(64)}` } as typeof sampleReceipt.receipt, hash = await hashReceipt(r);
  if (!(await checkReceiptFile({ receipt: r, hash })).ok) throw new Error('The unedited file should pass');
  const x = r.amountReceived; return JSON.stringify({ receipt: { ...r, amountReceived: `${Number(x[0]) % 9 + 1}${x.slice(1)}` }, hash });
}
const verify: Scene = {
  prep: async (p) => { await p.goto(`${APP}/verify`); await p.waitForLoadState('networkidle'); await chrome(p, 'Live app, with an edited sample receipt'); },
  run: async (p, at) => {
    await at(0, 1.2); await glide(p, p.locator('label', { hasText: 'Choose receipt file' })); await at(0, 3); await p.locator('input[type=file]').setInputFiles({ name: 'receipt-edited.json', mimeType: 'application/json', buffer: Buffer.from(await editedReceipt()) });
    await p.getByText(/not an unchanged QuietInvoice receipt/).waitFor(); await p.waitForTimeout(300); await scroll(p, '[aria-live=polite]', 700, 700);
  },
};
const liveQuote = (reveal: number): Scene => ({
  live: true, prep: async (p) => { await signIn(p, `${APP}/invoices/new`); await fillInvoice(p); await chrome(p, LIVE); },
  run: async (p, at) => {
    await at(0, 0.3); await scroll(p, 'main section:nth-of-type(2)', 500, 330); await click(p, p.getByRole('button', { name: 'Get confidential quote' })); await p.getByText(/up to 5\.\d+ USDT/).waitFor(); await wait(300);
    await at(reveal, 0.2); await scroll(p, 'main section', 600, 140); await click(p, p.getByRole('button', { name: 'Show private balance' })); await p.getByText('0 USDT', { exact: true }).waitFor(); await wait(300);
    await wait(1100); await p.evaluate(() => { [...document.querySelectorAll('button')].find((b) => /^Sign and pay/.test(b.textContent ?? ''))!.id = 'vx-pay'; }); await scroll(p, '#vx-pay', 800, 820); await glide(p, p.locator('#vx-pay')); await wait(300);
  },
});
const file = (f: string) => readFileSync(join(ROOT, 'evidence/tests', f), 'utf8').split('\n');
const tests = slide('term', null, async (p, at) => {
  const put = (l: string, c = '') => p.evaluate(([l, c]) => (window as never as { term: (l: string) => void }).term(`<span class="${c}">${l!.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</span>`), [l, c]);
  const unit = file('vitest.txt').map((l) => l.trim()).filter((l) => l.startsWith('✓')).map((l) => l.replace(/\s+\d+ms$/, '')).filter((l) => l.length < 116), pick = [...unit.filter((l) => l.includes('integration')).slice(0, 9), ...unit.filter((l) => l.includes('security')).slice(0, 6)];
  const total = file('vitest.txt').find((l) => /Tests .*passed/.test(l))!.trim(), pass = (f: string) => file(f).find((l) => / passed/.test(l))!.trim();
  await at(0, 0.2); await put('$ npm test', 'cmd'); for (const l of pick) { await put(l); await wait(170); } await put('…'); await put(total, 'ok');
  await at(1, 0.2); await put('\n$ npm run test:e2e', 'cmd'); await wait(500); await put(pass('playwright.txt'), 'ok'); await wait(1300); await put(`\n$ BASE_URL=${APP} npm run test:e2e`, 'cmd'); await wait(500); await put(pass('playwright-hosted.txt'), 'ok');
});
const access: Scene = { prep: preview('supplier'), run: async (p, at) => { await at(0, 3); await scroll(p, 'main h1', 900, 200); await at(1, 0.1); await tab(p, 'Auditor'); await wait(400); await at(1, 5.2); await glide(p, p.getByRole('button', { name: 'Summary access' })); } };

const SCENES: Record<string, Record<string, Scene>> = {
  pitch: {
    problem: slide('problem'), solution: slide('solution'), limits: slide('limits-pitch'), end: slide('end-pitch'), verify, quote: liveQuote(2),
    create: { live: true, prep: async (p) => { await signIn(p, `${APP}/invoices/new`); await p.getByLabel('Supplier name').fill('Test Supplier'); await p.getByLabel('Invoice reference').fill('DEMO-1'); await p.getByLabel('Pay by').fill('2027-02-01T10:00'); await chrome(p, LIVE); await scroll(p, 'form', 1, 150); },
      run: async (p, at) => { await at(0, 1.3); await type(p, 'Supplier wallet address', SUPPLIER, 14); await type(p, 'Invoice amount (USDC)', '5', 60); await type(p, 'Never settle below (USDC)', '5', 60); await wait(200); } },
    settle: { prep: preview('track'), run: async (p, at) => { await at(1, 0.1); await tab(p, 'Receipt'); await wait(500); await scroll(p, '[data-tour=receipt]', 900, 170); } },
    why: { prep: preview('supplier'), run: async (p, at) => { await at(0, 3); await scroll(p, 'main h1', 900, 200); await at(1, 0); await tab(p, 'Auditor'); await at(1, 7); await click(p, p.getByRole('button', { name: 'Full access' })); } },
  },
  technical: {
    arch: slide('arch'), livequote: liveQuote(1), verify, tests, access, finding: slide('finding', null, async (p, at) => { await at(0); await cue(p, 0); await at(1); await cue(p, 1); await at(1, 4.2); await cue(p, '1b'); await at(2); await cue(p, 2); }),
    limits: slide('limits-technical'), end: slide('end-technical'),
    states: slide('states', STATUSES.map((s) => STATUS_LABEL[s]), async (p, at) => { await at(0, 3.5); await cue(p, '0b'); await at(1); await cue(p, 1); }),
    topup: { live: true, prep: async (p) => { await signIn(p, `${APP}/balance`); await p.getByText(/In your wallet: 0 USDT/).waitFor(); await chrome(p, LIVE); await scroll(p, 'main .card:nth-of-type(2)', 1, 160); },
      run: async (p, at) => { await at(0, 1.5); await type(p, 'Amount', '1000', 90); await click(p, p.getByRole('button', { name: 'Review top-up' })); await p.getByText('Deposit address').waitFor(); await at(2, 0.3); await scroll(p, 'aside', 900, 150); } },
    request: code('src/server/payments.ts', 'const want: QuoteWant', "throw new AppError(502, 'unsafe_quote'", [["swapType: 'EXACT_OUTPUT'"], ["depositType: 'CONFIDENTIAL_INTENTS'"], ["confidentiality: 'advanced'", 'oneClick.quote']]),
    guard: code('src/lib/quote.ts', '/** Every reason', '  return q;', [['refusing to continue'], ['Object.entries(want)', 'verifySignature(res)'], ['opts.minimumOut)']]),
    sign: code('src/lib/intent.ts', 'const payload = z.strictObject', '  return parsed;', [["z.literal('transfer')", "verifying_contract: z.literal"], ['want.signer', 'want.depositAddress)', 'want.assetId)', 'want.amountIn)', 'nothing was signed'], ['Runs on the server']], ['signer_id: z.string', 'deadline: z.iso', 'nonce: z.string']),
    submit: code('src/server/payments.ts', '  // Recorded as submitted BEFORE', "  return { duplicate: false };", [['BEFORE the network call', "state = 'submitted', submitted_at", 'await tx(async', 'oneClick.submitIntent'], ['Otherwise the outcome is unknown']]),
    evidence: code('src/lib/evidence.ts', '/** Reads the transaction itself', '  return { ok: true', [['getTransactionReceipt', 'want.token)', 'amount === 0n'], ['amount < want.minimum', 'want.confirmations))', 'want.notBefore &&']]),
    privacy: { prep: async (p) => { await p.goto(`${APP}/security`); await p.waitForLoadState('networkidle'); await chrome(p, 'Live app'); }, run: async (p, at) => { await at(0, 1); await scroll(p, 'table', 1100, 190); await at(1, 5.5); } },
    deploy: { prep: async (p) => { await p.goto(APP); await p.waitForLoadState('networkidle'); await chrome(p, 'Live app'); }, run: async (p, at) => { await at(0, 1.5); await p.evaluate(async () => { const t0 = performance.now(); await new Promise<void>((d) => { const f = (t: number) => { const k = Math.min(1, (t - t0) / 4200); scrollTo(0, 900 * k * k * (3 - 2 * k)); if (k < 1) requestAnimationFrame(f); else d(); }; requestAnimationFrame(f); }); }); } },
  },
};

mkdirSync(join(out, name), { recursive: true });
const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined;
for (const t of timings) {
  const mp4 = join(out, name, `${t.id}.mp4`), scene = SCENES[name]![t.id];
  if (only && !only.split(',').includes(t.id)) continue;
  if (only && existsSync(mp4)) rmSync(mp4);
  if (!scene) throw new Error(`No scene ${t.id}`);
  const browser = await chromium.launch({ proxy }), page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
  page.setDefaultTimeout(60_000); pos = { x: 960, y: 700 };
  await page.addInitScript({ content: 'globalThis.__name = (f) => f' }); // tsx wraps functions with this helper
  if (scene.live) await useWallet(page);
  await scene.prep(page); await wait(400);
  const dir = join(out, name, t.id); rmSync(dir, { recursive: true, force: true }); mkdirSync(dir);
  const cdp = await page.context().newCDPSession(page), frames: { f: string; t: number }[] = []; let t0 = 0;
  cdp.on('Page.screencastFrame', (e) => { const f = `${String(frames.length).padStart(5, '0')}.jpg`; frames.push({ f, t: Math.max(0, (Date.now() - t0) / 1000) }); writeFileSync(join(dir, f), Buffer.from(e.data, 'base64')); void cdp.send('Page.screencastFrameAck', { sessionId: e.sessionId }).catch(() => {}); });
  t0 = Date.now(); await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 93 });
  const at: At = async (n, plus = 0) => { const c = t.cues[n]; if (c !== undefined) await wait(Math.max(0, t0 + (c + plus) * 1000 - Date.now())); };
  await scene.run(page, at, t.length * 1000);
  const used = (Date.now() - t0) / 1000; await wait(Math.max(0, t.length * 1000 - used * 1000)); await cdp.send('Page.stopScreencast'); await browser.close();
  const list = frames.map((x, i) => `file '${x.f}'\nduration ${Math.max(0.001, (frames[i + 1]?.t ?? t.length) - (i ? x.t : 0)).toFixed(4)}`).join('\n');
  writeFileSync(join(dir, 'list.txt'), `${list}\nfile '${frames.at(-1)!.f}'\n`);
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-i', join(dir, 'list.txt'), '-vf', 'fps=30,scale=1920:1080,format=yuv420p,tpad=stop_mode=clone:stop_duration=3', '-t', String(t.length), '-c:v', 'libx264', '-preset', 'fast', '-crf', '20', mp4]);
  rmSync(dir, { recursive: true });
  console.log(`${t.id}: ${t.length}s, ${frames.length} frames${used > t.length + 0.05 ? `  OVERRAN by ${(used - t.length).toFixed(1)}s` : ''}`);
}
if (timings.every((t) => existsSync(join(out, name, `${t.id}.mp4`)))) {
  writeFileSync(join(out, name, 'all.txt'), timings.map((t) => `file '${t.id}.mp4'`).join('\n'));
  const r = spawnSync('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-i', join(out, name, 'all.txt'), '-i', join(audio, `${name}.wav`), '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'slow', '-crf', '24', '-c:a', 'aac', '-b:a', '128k', '-af', 'loudnorm=I=-16:TP=-1.5', '-ar', '48000', '-movflags', '+faststart', join(out, `${name}.mp4`)], { stdio: 'inherit' });
  console.log(r.status === 0 ? `Wrote ${name}.mp4` : 'Final encode failed');
}
