/**
 * Runs against a deployed app: BASE_URL=https://... npm run test:e2e
 * Uses a throwaway wallet with no funds. It gets a live quote and reads its real, empty private balance.
 * It never submits a payment, and cancels the invoice it made.
 */
import { expect, test } from '@playwright/test';
import { decodeFunctionData, encodeAbiParameters, erc20Abi, type Hex } from 'viem';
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

test('hosted: a top-up asks the wallet for exactly one USDT transfer to the quoted address, and declining is safe', async ({ page }) => {
  const { sent } = await useWallet(page);
  // MOCKED wallet balance, so the button is enabled for an empty wallet. The quote is live.
  const rich = encodeAbiParameters([{ type: 'tuple[]', components: [{ type: 'bool' }, { type: 'bytes' }] }], [[[true, encodeAbiParameters([{ type: 'uint256' }], [10n ** 24n])], [true, encodeAbiParameters([{ type: 'uint256' }], [10n ** 24n])]]]);
  await page.route('https://bsc-dataseed.bnbchain.org/**', async (r) => { const q = r.request().postDataJSON() as { id: number } | { id: number }[], f = (x: { id: number }) => ({ jsonrpc: '2.0', id: x.id, result: rich }); await r.fulfill({ json: Array.isArray(q) ? q.map(f) : f(q), headers: { 'access-control-allow-origin': '*' } }); });
  await signIn(page, '/balance'); await expect(page.getByText(/In your wallet: 1,000,000 USDT/)).toBeVisible({ timeout: 20_000 });
  await page.getByLabel('Amount').fill('6'); await page.getByRole('button', { name: 'Review top-up' }).click();
  const send = page.getByRole('button', { name: 'Send 6 USDT' }); await expect(send).toBeEnabled({ timeout: 30_000 });
  console.log((await page.locator('dl.rows').first().innerText()).replaceAll('\n', ' | '));
  const shown = (await page.locator('dl.rows .mono').first().innerText()).toLowerCase(); await send.click();
  await expect(page.getByText(/You declined the request/)).toBeVisible(); expect(sent).toHaveLength(1);
  const t = sent[0]!, call = decodeFunctionData({ abi: erc20Abi, data: t.data as Hex });
  expect(t.to!.toLowerCase()).toBe('0x55d398326f99059ff775485246999027b3197955'); expect(BigInt(t.value ?? '0x0')).toBe(0n);
  expect(call.functionName).toBe('transfer'); expect(String(call.args![0]).toLowerCase()).toBe(shown); expect(call.args![1]).toBe(6n * 10n ** 18n);
});
