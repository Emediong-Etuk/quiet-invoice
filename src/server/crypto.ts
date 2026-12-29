import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';
import { config } from './config';

const key = () => Buffer.from(config().DATA_KEY, 'hex');
/** AES-256-GCM. `context` binds a ciphertext to its row, so blobs cannot be swapped between rows. */
export function seal(data: Buffer | string, context: string): Buffer {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key(), iv).setAAD(Buffer.from(context));
  const body = Buffer.concat([c.update(data), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]);
}
export function open(blob: Buffer, context: string): Buffer {
  const d = createDecipheriv('aes-256-gcm', key(), blob.subarray(0, 12)).setAAD(Buffer.from(context)).setAuthTag(blob.subarray(12, 28));
  return Buffer.concat([d.update(blob.subarray(28)), d.final()]);
}
export const sealJson = (v: unknown, context: string) => seal(JSON.stringify(v), context);
export const openJson = <T>(b: Buffer, context: string) => JSON.parse(open(b, context).toString()) as T;

export const newId = (prefix: string) => `${prefix}_${randomBytes(16).toString('base64url')}`;
export const newToken = () => randomBytes(32).toString('base64url');
export const newSalt = () => randomBytes(32).toString('hex');
export const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');
/** Lets the database enforce uniqueness of a transaction without storing the link in the clear. */
export const blindIndex = (v: string) => createHmac('sha256', key()).update(v.toLowerCase()).digest('hex');
