import { z } from 'zod';
import { createGrant, createLink, listGrants, listLinks, revokeGrant, revokeLink } from '@/server/access';
import { requireAddress } from '@/server/auth';
import { notFound } from '@/server/errors';
import { body, route } from '@/server/http';
import { cancelInvoice, finalizeDraft } from '@/server/invoices';
import { prepareSignature, requestQuote, submitPayment } from '@/server/payments';
import { setPublished } from '@/server/settlements';
type P = { id: string; action: string };
const id = z.string().max(80);
export const GET = route<P>(async (_r, p) => {
  const me = await requireAddress();
  if (p.action === 'links') return { links: await listLinks(me, p.id) };
  if (p.action === 'grants') return { grants: await listGrants(me, p.id) };
  throw notFound();
});
export const POST = route<P>(async (req, p) => {
  const me = await requireAddress(), b = await body(req);
  switch (p.action) {
    case 'open': return finalizeDraft(me, p.id);
    case 'cancel': return cancelInvoice(me, p.id);
    case 'quote': return requestQuote(me, p.id, z.object({ idempotencyKey: z.uuid() }).parse(b).idempotencyKey);
    case 'prepare': return prepareSignature(me, p.id, z.object({ paymentId: id }).parse(b).paymentId);
    case 'submit': {
      const s = z.object({ paymentId: id, signature: z.string().max(300) }).parse(b);
      return submitPayment(me, p.id, s.paymentId, s.signature);
    }
    case 'publish': return setPublished(me, p.id, z.object({ published: z.boolean() }).parse(b).published);
    case 'links': return createLink(me, p.id, b);
    case 'grants': return createGrant(me, p.id, b);
    default: throw notFound();
  }
});
export const DELETE = route<P>(async (req, p) => {
  const me = await requireAddress(), target = z.object({ id }).parse(await body(req)).id;
  if (p.action === 'links') return revokeLink(me, p.id, target);
  if (p.action === 'grants') return revokeGrant(me, p.id, target);
  throw notFound();
});
