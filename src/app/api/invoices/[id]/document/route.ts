import { requireAddress } from '@/server/auth';
import { badRequest } from '@/server/errors';
import { fileResponse, route } from '@/server/http';
import { getOwned, MAX_DOCUMENT, readDocument, saveDocument } from '@/server/invoices';
type P = { id: string };
export const GET = route<P>(async (_r, { id }) => { await getOwned(await requireAddress(), id); return fileResponse(await readDocument(id)); });
export const POST = route<P>(async (req, { id }) => {
  const me = await requireAddress();
  if (Number(req.headers.get('content-length') ?? 0) > MAX_DOCUMENT + 10_000) throw badRequest('Files can be up to 2 MB');
  const file = (await req.formData()).get('file');
  if (!(file instanceof File)) throw badRequest('Attach a file');
  await saveDocument(me, id, file.name, Buffer.from(await file.arrayBuffer()));
}, { limit: 10 });
