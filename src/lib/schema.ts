import { z } from 'zod';
import { getAddress, isAddress } from 'viem';
import { ASSETS, DESTINATION_KEYS, SOURCE_KEYS } from './assets';
import { parseAmount } from './money';

export const evmAddress = z.string().trim().refine((a) => isAddress(a), 'Enter a valid 0x address').transform((a) => getAddress(a));
const text = (max: number) => z.string().trim().max(max);

export const invoiceInput = z.object({
  reference: text(60).min(1, 'Add a reference'),
  supplierName: text(120).min(1, 'Add the supplier name'),
  supplierAddress: evmAddress,
  source: z.enum(SOURCE_KEYS),
  destination: z.enum(DESTINATION_KEYS),
  amount: z.string(),
  minimum: z.string(),
  dueAt: z.iso.datetime({ offset: true }),
  description: text(2000).default(''),
}).superRefine((v, ctx) => {
  const d = ASSETS[v.destination].decimals;
  const read = (k: 'amount' | 'minimum') => {
    try { return parseAmount(v[k], d); } catch (e) { ctx.addIssue({ code: 'custom', path: [k], message: (e as Error).message }); return null; }
  };
  const amount = read('amount'), minimum = read('minimum');
  if (amount !== null && amount <= 0n) ctx.addIssue({ code: 'custom', path: ['amount'], message: 'Enter an amount above zero' });
  if (minimum !== null && minimum <= 0n) ctx.addIssue({ code: 'custom', path: ['minimum'], message: 'Enter an amount above zero' });
  if (amount !== null && minimum !== null && minimum > amount) ctx.addIssue({ code: 'custom', path: ['minimum'], message: 'The minimum cannot be more than the invoice amount' });
  if (new Date(v.dueAt) <= new Date()) ctx.addIssue({ code: 'custom', path: ['dueAt'], message: 'Choose a date in the future' });
});
export type InvoiceInput = z.infer<typeof invoiceInput>;
