/** The only assets the app will quote. Each route is checked by `npm run check:routes`. */
export type ChainKey = 'bsc' | 'base' | 'arbitrum';
export const CHAINS = {
  bsc: { id: 56, name: 'BNB Chain', explorer: 'https://bscscan.com', confirmations: 15 },
  base: { id: 8453, name: 'Base', explorer: 'https://basescan.org', confirmations: 10 },
  arbitrum: { id: 42161, name: 'Arbitrum', explorer: 'https://arbiscan.io', confirmations: 20 },
} as const satisfies Record<ChainKey, { id: number; name: string; explorer: string; confirmations: number }>;

export interface Asset {
  key: string;
  assetId: string;
  symbol: 'USDT' | 'USDC';
  decimals: number;
  chain: ChainKey;
  contract: `0x${string}`;
}
export const ASSETS = {
  'usdt-bsc': { key: 'usdt-bsc', assetId: 'nep141:bnb-0x55d398326f99059ff775485246999027b3197955.omdep.near', symbol: 'USDT', decimals: 18, chain: 'bsc', contract: '0x55d398326f99059ff775485246999027b3197955' },
  'usdc-bsc': { key: 'usdc-bsc', assetId: 'nep141:bnb-0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d.omdep.near', symbol: 'USDC', decimals: 18, chain: 'bsc', contract: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d' },
  'usdc-base': { key: 'usdc-base', assetId: 'nep141:base-0x833589fcd6edb6e08f4c7c32d4f71b54bda02913.omft.near', symbol: 'USDC', decimals: 6, chain: 'base', contract: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913' },
  'usdc-arbitrum': { key: 'usdc-arbitrum', assetId: 'nep141:arb-0xaf88d065e77c8cc2239327c5edb3a432268e5831.omft.near', symbol: 'USDC', decimals: 6, chain: 'arbitrum', contract: '0xaf88d065e77c8cc2239327c5edb3a432268e5831' },
} as const satisfies Record<string, Asset>;
export type AssetKey = keyof typeof ASSETS;
export const SOURCE_KEYS = ['usdt-bsc', 'usdc-bsc'] as const;
export const DESTINATION_KEYS = ['usdc-base', 'usdc-arbitrum', 'usdt-bsc', 'usdc-bsc'] as const;

export const asset = (key: AssetKey): Asset => ASSETS[key];
export const label = (key: AssetKey) => `${ASSETS[key].symbol} on ${CHAINS[ASSETS[key].chain].name}`;
export const txUrl = (chain: ChainKey, hash: string) => `${CHAINS[chain].explorer}/tx/${hash}`;
