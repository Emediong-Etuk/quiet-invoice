import { route } from '@/server/http';
import { publishedEvidence } from '@/server/settlements';
export const GET = route(async () => ({ evidence: await publishedEvidence() }));
