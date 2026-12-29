import { z } from 'zod';
import { supplierConfirm, supplierInvoice, supplierView } from '@/server/access';
import { body, route } from '@/server/http';
import { reconcile } from '@/server/payments';
export const GET = route(async (req) => {
  const token = req.headers.get('x-invoice-token');
  await reconcile((await supplierInvoice(token)).id);
  return supplierView(await supplierInvoice(token));
}, { limit: 120 });
export const POST = route(async (req) => {
  const row = await supplierInvoice(req.headers.get('x-invoice-token'));
  await supplierConfirm(row, z.object({ commitment: z.string().length(64) }).parse(await body(req)).commitment);
});
