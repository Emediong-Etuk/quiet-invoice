import { z } from 'zod';
import { evmAddress } from '@/lib/schema';
import { createChallenge } from '@/server/auth';
import { body, route } from '@/server/http';
export const POST = route(async (req) => createChallenge(z.object({ address: evmAddress }).parse(await body(req)).address), { limit: 15 });
