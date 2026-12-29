/**
 * Runs against a deployed app: BASE_URL=https://... npm run test:e2e
 * Uses a throwaway wallet with no funds. It gets a live quote and reads its real, empty private balance.
 * It never submits a payment, and cancels the invoice it made.
 */
import { expect, test } from '@playwright/test';
import { privateKeyToAccount, generatePrivateKey } from 'viem/accounts';
import { signIn, useWallet } from './wallet';
test('hosted: sign in, create, quote, read private balance, refuse an unfunded payment, cancel', async ({ page }) => {
  test.setTimeout(120_000); await useWallet(page); await signIn(page, '/invoices/new');
  await page.getByLabel('Supplier name').fill('Hosted check'); await page.getByLabel('Invoice reference').fill('CHECK-1');
  await page.getByLabel('Supplier wallet address').fill(privateKeyToAccount(generatePrivateKey()).address); await page.getByLabel('Invoice amount (USDC)').fill('5'); await page.getByLabel('Pay by').fill('2030-01-01T10:00');
  await page.getByRole('button', { name: 'Create invoice' }).click(); await page.getByRole('link', { name: 'Pay invoice' }).click();
  await page.getByRole('button', { name: 'Get confidential quote' }).click(); await expect(page.getByText(/up to 5\.\d+ USDT/)).toBeVisible({ timeout: 40_000 });
  const sign = page.getByRole('button', { name: /Sign and pay/ }); await expect(sign).toBeDisabled();
  await page.getByRole('button', { name: 'Show private balance' }).click();
  await expect(page.getByText('0 USDT', { exact: true })).toBeVisible({ timeout: 30_000 }); await expect(page.getByText(/balance is too low/)).toBeVisible(); await expect(sign).toBeDisabled();
  await page.getByRole('link', { name: 'Back to invoice' }).click(); page.on('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Cancel invoice' }).click(); await expect(page.getByText('Cancelled').first()).toBeVisible();
});
