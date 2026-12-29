import { requireAddress } from '@/server/auth';
import { body, route } from '@/server/http';
import { listTopups, quoteTopup } from '@/server/topups';
export const GET = route(async () => ({ topups: await listTopups(await requireAddress()) }));
export const POST = route(async (req) => quoteTopup(await requireAddress(), await body(req)), { limit: 15 });
