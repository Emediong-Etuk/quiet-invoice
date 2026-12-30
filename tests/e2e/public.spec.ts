import { expect, test } from '@playwright/test';
const PAGES = ['/', '/product', '/security', '/docs', '/explorer', '/verify', '/demo', '/preview', '/dashboard', '/balance', '/audit', '/settings', '/invoices/new', '/s'];
test('every page loads without errors or sideways scrolling', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => m.type() === 'error' && errors.push(`${page.url()} ${m.text()}`));
  for (const p of PAGES) { await page.goto(p); await expect(page.locator('main').getByRole('heading').or(page.getByRole('alert')).first()).toBeVisible(); expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), p).toBeLessThanOrEqual(0); }
  expect(errors).toEqual([]);
  await page.goto('/demo');
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('video')].map((v) => v.readyState > 0 && v.duration > 60 && !v.error)), { timeout: 20_000 }).toEqual([true, true]);
  for (const f of ['pitch', 'technical']) expect(await page.evaluate(async (f) => (await (await fetch(`/${f}.vtt`)).text()).startsWith('WEBVTT'), f)).toBe(true);
});
test('the tour runs all ten steps, goes back, exits and restarts', async ({ page }) => {
  await page.goto('/preview'); await expect(page.getByTestId('sample-banner')).toHaveText('Illustrative data – no blockchain transaction has occurred.');
  await page.getByRole('button', { name: 'Take the tour' }).click();
  for (let i = 1; i <= 10; i++) {
    await expect(page.getByText(`${i} of 10`)).toBeVisible();
    const box = (await page.locator('.driver-popover').boundingBox())!, v = page.viewportSize()!; expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(v.width); expect(box.y).toBeGreaterThanOrEqual(0); expect(box.y + box.height).toBeLessThanOrEqual(v.height);
    if (i === 3) { await page.getByRole('button', { name: 'Previous' }).click(); await expect(page.getByText('2 of 10')).toBeVisible(); await page.getByRole('button', { name: 'Next' }).click(); await expect(page.getByText('3 of 10')).toBeVisible(); }
    await page.getByRole('button', { name: i === 10 ? 'Finish' : 'Next' }).click();
  }
  await page.reload(); await page.getByRole('button', { name: 'Restart tour' }).click(); await page.getByRole('button', { name: 'Skip tour' }).click(); await expect(page.locator('.driver-popover')).toHaveCount(0);
});
test('security headers are set', async ({ request }) => { const h = (await request.get('/')).headers(); expect(h['content-security-policy']).toContain("frame-ancestors 'none'"); expect(h['x-content-type-options']).toBe('nosniff'); expect(h['x-powered-by']).toBeUndefined(); });
