import { cookies } from 'next/headers';
import { recoverMessageAddress, type Hex } from 'viem';
import { z } from 'zod';
import { ASSETS, SOURCE_KEYS } from '@/lib/assets';
import { encodeErc191Signature } from '@/lib/intent';
import { ownershipPayload } from '@/lib/nonce';
import { balanceCookie, balanceCookieOpts, requireAddress } from '@/server/auth';
import { deps, OneClickError } from '@/server/deps';
import { AppError, badRequest } from '@/server/errors';
import { body, route } from '@/server/http';

const pick = (all: { tokenId: string; available: string }[]) =>
  SOURCE_KEYS.map((key) => ({ asset: key, available: all.find((b) => b.tokenId === ASSETS[key].assetId || b.tokenId.endsWith(`:${ASSETS[key].assetId}`))?.available ?? '0' }));
const load = (token: string) => deps().oneClick.balances(token).then((r) => pick(r.balances));

export const GET = route(async () => {
  const me = await requireAddress(), jar = await cookies(), [owner, token] = (jar.get(balanceCookie())?.value ?? '').split('|');
  if (!token || owner !== me) return { locked: true, payload: ownershipPayload(me) };
  try { return { locked: false, balances: await load(token) }; } catch (e) {
    if (e instanceof OneClickError && e.status === 401) return { locked: true, payload: ownershipPayload(me) };
    throw new AppError(502, 'upstream', 'Your private balance could not be read. Try again.');
  }
});
export const POST = route(async (req) => {
  const me = await requireAddress();
  const { payload, signature } = z.object({ payload: z.string().max(600), signature: z.string().max(300) }).parse(await body(req));
  const p = z.strictObject({ signer_id: z.literal(me), verifying_contract: z.literal('intents.near'), deadline: z.string(), nonce: z.string(), intents: z.array(z.never()).length(0) }).safeParse(JSON.parse(payload));
  if (!p.success || (await recoverMessageAddress({ message: payload, signature: signature as Hex }).catch(() => '')).toLowerCase() !== me) throw badRequest('That signature is not from the signed-in wallet');
  try {
    const s = await deps().oneClick.authenticate(payload, encodeErc191Signature(signature));
    (await cookies()).set(balanceCookie(), `${me}|${s.accessToken}`, { ...balanceCookieOpts(), maxAge: Math.max(60, s.expiresIn - 30) });
    return { locked: false, balances: await load(s.accessToken) };
  } catch { throw new AppError(502, 'upstream', 'Your private balance could not be read. Try again.'); }
}, { limit: 15 });
