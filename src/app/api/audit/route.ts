import { auditorList } from '@/server/access';
import { requireAddress } from '@/server/auth';
import { route } from '@/server/http';
export const GET = route(async () => ({ invoices: await auditorList(await requireAddress()) }));
