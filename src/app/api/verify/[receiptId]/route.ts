import { route } from '@/server/http';
import { publicVerification } from '@/server/settlements';
export const GET = route<{ receiptId: string }>(async (_r, { receiptId }) => publicVerification(receiptId), { limit: 60 });
