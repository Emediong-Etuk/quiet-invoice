/**
 * Journey A uses LIVE NEAR Intents quotes and an unfunded wallet; no money moves.
 * Journeys B and C start from a settlement seeded with MOCKED NEAR Intents and chain data,
 * so they test access and receipts, not settlement.
 */
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createLink } from '@/server/access';
import { setPublished } from '@/server/settlements';
import { check, mockWorld, toSubmitted, wallet } from '../helpers';
import { signIn, useWallet } from './wallet';

async function seedSettled() { const w = mockWorld(), me = wallet(), s = await toSubmitted({}, me); w.report(s.deposit, 'SUCCESS', [w.transfer()]); expect(await check(s.id)).toBe('SETTLED'); return s; }

test('A: business creates an invoice, gets a live confidential quote, and an unfunded payment never settles', async ({ page, browser }) => {
  const { signed } = await useWallet(page);
  await signIn(page, '/dashboard');
  await expect(page.getByText('No invoices yet')).toBeVisible();
  await page.getByRole('link', { name: 'New invoice' }).click();
  await page.getByRole('button', { name: 'Create invoice' }).click();
  await expect(page.locator('[aria-invalid=true]').first()).toBeVisible();
  await page.getByLabel('Supplier name').fill('E2E Supplier'); await page.getByLabel('Invoice reference').fill('E2E-1');
  await page.getByLabel('Supplier wallet address').fill(wallet().a.address); await page.getByLabel('Invoice amount (USDC)').fill('5'); await page.getByLabel('Pay by').fill('2030-01-01T10:00');
  await page.locator('input[type=file]').setInputFiles({ name: 'order.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 test') });
  await page.getByRole('button', { name: 'Create invoice' }).click();
  await expect(page.getByRole('heading', { name: 'E2E Supplier' })).toBeVisible();
  await expect(page.getByText('Download order.pdf')).toBeVisible();

  await page.getByRole('button', { name: 'Create link' }).click();
  const link = await page.locator('p.mono', { hasText: '/s#' }).innerText();
  const supplier = await (await browser.newContext()).newPage(), urls: string[] = [];
  supplier.on('request', (r) => urls.push(r.url())); await supplier.goto(link);
  await supplier.getByRole('button', { name: 'These details are correct' }).click(); await expect(supplier.getByText('You confirmed these details')).toBeVisible();
  expect(urls.filter((u) => new URL(u).pathname + new URL(u).search !== '/s' && u.includes(link.split('#')[1]!))).toEqual([]);

  await page.reload(); await page.getByRole('link', { name: 'Pay invoice' }).click();
  await page.getByRole('button', { name: 'Get confidential quote' }).click();
  await expect(page.getByText('Confidential', { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/up to 5\.\d+ USDT/)).toBeVisible();
  // Balance lookups are answered here with an error: the build container's proxy breaks them. The app must warn, then allow.
  await expect(page.getByRole('button', { name: /Sign and pay/ })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Show private balance' })).toBeVisible({ timeout: 20_000 }); // the first lookup has finished
  await page.route('**/api/balance', (r) => r.fulfill({ status: 502, json: { error: { code: 'upstream', message: 'mocked outage' } } }));
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByText(/could not read your private balance/)).toBeVisible({ timeout: 15_000 });
  const before = signed.length;
  await page.getByRole('button', { name: /Sign and pay 5 USDC/ }).click();
  await expect.poll(() => signed.length, { timeout: 30_000 }).toBe(before + 1);
  expect(JSON.parse(signed.at(-1)!).intents[0].intent).toBe('transfer');
  await expect(page.getByRole('button', { name: 'Check your wallet…' })).toBeHidden({ timeout: 30_000 });
  await page.waitForTimeout(3000);
  await expect(page.getByText('Settled', { exact: true })).toHaveCount(0); await expect(page.getByRole('link', { name: 'View receipt' })).toHaveCount(0);
  console.log('after unfunded submission:', (await page.locator('main .badge').first().innerText()), '|', await page.getByRole('alert').allInnerTexts());
});

test('B: supplier opens a link, sees the receipt, downloads it; a seeded payout fails the live check', async ({ page }) => {
  const s = await seedSettled(), l = await createLink(s.me.address, s.id, {});
  await page.goto(l.path); await expect(page.getByRole('heading', { name: 'You have been paid' })).toBeVisible();
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download receipt file' }).click()]), text = readFileSync(await d.path(), 'utf8'), r = JSON.parse(text);
  expect(r.receipt.amountReceived).toBe('5000000');
  await page.goto('/verify'); r.receipt.amountReceived = '9000000';
  await page.locator('input[type=file]').setInputFiles({ name: 'r.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(r)) });
  await expect(page.getByText(/not match its fingerprint/)).toBeVisible();
  // The transaction was invented by the seed, so the real network must not confirm it.
  await page.getByLabel('Receipt ID').fill(r.receipt.receiptId); await page.getByRole('button', { name: 'Verify', exact: true }).click();
  await expect(page.getByTestId('verify-result')).toBeVisible({ timeout: 40_000 }); await expect(page.getByText('Settled. The payout is on')).toHaveCount(0);
  await expect(page.getByTestId('verify-result')).not.toContainText(r.receipt.recipient);
  await page.route('**/api/supplier', (r) => r.fulfill({ status: 429, json: { error: { code: 'rate_limited', message: 'Too many requests.' } } }));
  await page.goto('about:blank'); await page.goto(l.path); await expect(page.getByText('Your link may still be fine')).toBeVisible({ timeout: 15_000 });
  await page.unroute('**/api/supplier'); await page.getByRole('button', { name: 'Try again' }).click(); await expect(page.getByRole('heading', { name: 'You have been paid' })).toBeVisible();
  await page.goto('/s#wrong'); await expect(page.getByText('This invoice link is not valid')).toBeVisible();
});

test('C: auditor sees only the granted invoice until access is revoked', async ({ page, browser }) => {
  const a = await seedSettled(), b = await seedSettled();
  const biz = await (await browser.newContext()).newPage(); await useWallet(biz, a.me.a); const { account } = await useWallet(page);
  await signIn(biz, `/invoices/${a.id}`);
  await biz.getByLabel('Auditor name').fill('Ada'); await biz.getByLabel('Auditor wallet').fill(account.address); await biz.getByRole('button', { name: 'Give access' }).click(); await expect(biz.getByText('Ada')).toBeVisible();
  await signIn(page, '/audit'); await page.getByRole('link', { name: /A-1/ }).click();
  await expect(page.getByText('The business shared a summary')).toBeVisible(); await expect(page.getByText('Acme')).toHaveCount(0);
  await page.goto(`/audit/${b.id}`); await expect(page.getByText('You do not have access')).toBeVisible();
  expect((await page.request.get(`/api/invoices/${a.id}`)).status()).toBe(404);
  await biz.getByRole('button', { name: 'Revoke' }).click(); await expect(biz.getByText('Revoked', { exact: true })).toBeVisible();
  await page.goto(`/audit/${a.id}`); await expect(page.getByText('You do not have access')).toBeVisible();
  await setPublished(a.me.address, a.id, false);
});
