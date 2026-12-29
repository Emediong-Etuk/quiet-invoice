import { z } from 'zod';
import { createSession, currentAddress, endSession, setSessionCookie } from '@/server/auth';
import { body, route } from '@/server/http';
export const GET = route(async () => ({ address: await currentAddress() }));
export const POST = route(async (req) => {
  const { nonce, signature } = z.object({ nonce: z.string().max(64), signature: z.string().regex(/^0x[0-9a-fA-F]+$/).max(2000) }).parse(await body(req));
  const s = await createSession(nonce, signature);
  await setSessionCookie(s.token, s.expires);
  return { address: s.address };
}, { limit: 15 });
export const DELETE = route(async () => { await endSession(); });
