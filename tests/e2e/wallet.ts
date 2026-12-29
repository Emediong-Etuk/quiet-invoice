import type { Page } from '@playwright/test';
import { privateKeyToAccount, generatePrivateKey } from 'viem/accounts';
import { hexToString, type Hex } from 'viem';
/** A throwaway, unfunded wallet injected into the page. It signs for real; transactions are recorded and declined. */
export async function useWallet(page: Page, account = privateKeyToAccount(generatePrivateKey())) {
  const signed: string[] = [];
  await page.exposeFunction('__sign', async (m: Hex) => { const t = hexToString(m); signed.push(t); return account.signMessage({ message: t }); });
  const sent: Record<string, string>[] = [];
  await page.exposeFunction('__sent', (t: Record<string, string>) => { sent.push(t); });
  await page.addInitScript((address) => {
    const provider = { on() {}, removeListener() {}, request: async ({ method, params }: { method: string; params?: string[] }) => {
      if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [address];
      if (method === 'eth_chainId') return '0x38';
      if (method === 'personal_sign') return (window as never as { __sign: (m: string) => Promise<string> }).__sign(params![0]!);
      if (method === 'wallet_requestPermissions') return [{ parentCapability: 'eth_accounts', caveats: [{ type: 'restrictReturnedAccounts', value: [address] }] }];
      if (method === 'eth_sendTransaction') { await (window as never as { __sent: (t: unknown) => Promise<void> }).__sent(params![0]); throw Object.assign(new Error('User rejected the request.'), { code: 4001 }); }
      throw Object.assign(new Error(`Test wallet refuses ${method}`), { code: 4200 });
    } };
    const announce = () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info: { uuid: 'e2e', name: 'Test Wallet', icon: 'data:image/svg+xml,<svg/>', rdns: 'test.wallet' }, provider }) }));
    window.addEventListener('eip6963:requestProvider', announce); announce();
  }, account.address);
  return { account, signed, sent };
}
export const signIn = async (page: Page, path: string) => { await page.goto(path); await page.getByRole('button', { name: 'Sign in with Test Wallet' }).click(); await page.getByRole('button', { name: 'Sign out' }).waitFor(); };
