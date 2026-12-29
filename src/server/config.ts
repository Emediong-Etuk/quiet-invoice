import { z } from 'zod';
const schema = z.object({
  DATABASE_URL: z.string().min(1),
  // Hex, or the base64 that Render's generateValue produces. Normalised to hex.
  DATA_KEY: z.string().transform((v, ctx) => {
    const b = /^[0-9a-f]{64}$/i.test(v) ? Buffer.from(v, 'hex') : Buffer.from(v, 'base64');
    if (b.length !== 32) { ctx.addIssue({ code: 'custom', message: 'DATA_KEY must be 32 bytes, as hex or base64' }); return z.NEVER; }
    return b.toString('hex');
  }),
  APP_ORIGIN: z.url().transform((u) => new URL(u).origin),
  ONE_CLICK_API_KEY: z.string().default(''),
  RPC_BSC: z.url().default('https://bsc-dataseed.bnbchain.org'),
  RPC_NEAR: z.url().default('https://rpc.mainnet.near.org'),
  RPC_BASE: z.url().default('https://mainnet.base.org'),
  RPC_ARBITRUM: z.url().default('https://arb1.arbitrum.io/rpc'),
});
let cached: z.infer<typeof schema> | undefined;
export const config = () => (cached ??= schema.parse({ ...process.env, APP_ORIGIN: process.env.APP_ORIGIN || process.env.RENDER_EXTERNAL_URL }));
