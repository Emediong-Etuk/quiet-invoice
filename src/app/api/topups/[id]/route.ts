import { requireAddress } from '@/server/auth';
import { body, route } from '@/server/http';
import { submitTopup } from '@/server/topups';
export const POST = route<{ id: string }>(async (req, { id }) => submitTopup(await requireAddress(), id, await body(req)));
