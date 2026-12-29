import { z } from 'zod';
const schema = z.object({
  DATABASE_URL: z.string().min(1),
  DATA_KEY: z.string().regex(/^[0-9a-f]{64}$/i, 'DATA_KEY must be 32 bytes of hex'),
  APP_ORIGIN: z.url().transform((u) => new URL(u).origin),
  ONE_CLICK_API_KEY: z.string().default(''),
  RPC_BSC: z.url().default('https://bsc-dataseed.bnbchain.org'),
  RPC_BASE: z.url().default('https://mainnet.base.org'),
  RPC_ARBITRUM: z.url().default('https://arb1.arbitrum.io/rpc'),
});
let cached: z.infer<typeof schema> | undefined;
export const config = () => (cached ??= schema.parse(process.env));
