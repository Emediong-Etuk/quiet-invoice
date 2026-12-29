import { z } from 'zod';
import { canonicalize, sha256Hex, type Json } from './canonical';

const units = z.string().regex(/^\d+$/);
const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/);
const assetRef = z.object({ symbol: z.string(), network: z.string(), chainId: z.number().int(), contract: address, decimals: z.number().int() });

export const receiptBody = z.object({
  version: z.literal(1),
  receiptId: z.string(),
  invoiceId: z.string(),
  invoiceReference: z.string(),
  invoiceCommitment: z.string().regex(/^[0-9a-f]{64}$/),
  status: z.literal('SETTLED'),
  confidentiality: z.enum(['basic', 'advanced']),
  source: assetRef,
  destination: assetRef,
  recipient: address,
  amountPaid: units,
  amountReceived: units,
  minimumRequired: units,
  costAboveFaceValue: z.string().regex(/^-?\d+$/),
  destinationTxHash: z.string().regex(/^0x[0-9a-f]{64}$/),
  destinationBlock: units,
  protocolDepositAddress: z.string(),
  protocolIntentHash: z.string().nullable(),
  settledAt: z.string(),
  verifiedAt: z.string(),
  verification: z.object({
    destination: z.literal('Read from the destination chain by RPC'),
    privateLeg: z.literal('Reported by the 1Click API; not publicly verifiable'),
  }),
  /** Random, so the public hash cannot be guessed from likely invoice values. */
  salt: z.string().regex(/^[0-9a-f]{64}$/),
});
export type ReceiptBody = z.infer<typeof receiptBody>;
export const receiptFile = z.object({ receipt: receiptBody, hash: z.string().regex(/^[0-9a-f]{64}$/) });

export const hashReceipt = (r: ReceiptBody) => sha256Hex(canonicalize(r as unknown as Json));

/** Integrity only: a matching hash does not show that a payment happened. */
export async function checkReceiptFile(input: unknown) {
  const parsed = receiptFile.safeParse(input);
  if (!parsed.success) return { ok: false as const, reason: 'This is not a QuietInvoice receipt' };
  const actual = await hashReceipt(parsed.data.receipt);
  return actual === parsed.data.hash
    ? { ok: true as const, receipt: parsed.data.receipt, hash: actual }
    : { ok: false as const, reason: 'The receipt was changed after it was issued' };
}
