import { auditorInvoice } from '@/server/access';
import { requireAddress } from '@/server/auth';
import { route } from '@/server/http';
export const GET = route<{ id: string }>(async (_r, { id }) => auditorInvoice(await requireAddress(), id));
