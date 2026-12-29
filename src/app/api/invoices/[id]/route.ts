import { businessDetail } from '@/server/access';
import { requireAddress } from '@/server/auth';
import { body, route } from '@/server/http';
import { getOwned, updateInvoice } from '@/server/invoices';
import { reconcile } from '@/server/payments';
type P = { id: string };
export const GET = route<P>(async (_r, { id }) => {
  const me = await requireAddress();
  await getOwned(me, id);
  await reconcile(id);
  return businessDetail(me, id);
});
export const PUT = route<P>(async (req, { id }) => updateInvoice(await requireAddress(), id, await body(req)));
