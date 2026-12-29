import { supplierInvoice } from '@/server/access';
import { fileResponse, route } from '@/server/http';
import { readDocument } from '@/server/invoices';
export const GET = route(async (req) => fileResponse(await readDocument((await supplierInvoice(req.headers.get('x-invoice-token'))).id)));
