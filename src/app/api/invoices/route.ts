import { requireAddress } from '@/server/auth';
import { body, route } from '@/server/http';
import { createInvoice, listInvoices } from '@/server/invoices';
export const GET = route(async () => ({ invoices: await listInvoices(await requireAddress()) }));
export const POST = route(async (req) => createInvoice(await requireAddress(), await body(req), req.headers.get('x-draft') === '1'));
