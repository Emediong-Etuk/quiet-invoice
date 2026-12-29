'use client';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/client';
import type { ReceiptBody } from '@/lib/receipt';
import { isInFlight } from '@/lib/state';
import type { Event, Inv } from './views';
export interface Payment { id: string; state: string; amountIn: string; minAmountIn: string; amountOut: string; minAmountOut: string; withdrawFee: string | null; timeEstimate: number; confidentiality: string; note: string | null; expiresAt: string; submittedAt: string | null }
export interface Detail { invoice: Inv; payment: Payment | null; settlement: { receipt: ReceiptBody; hash: string; published: boolean } | null; document: { name: string; mime: string } | null; events: Event[] }
export const useInvoice = (id: string) => useQuery({ queryKey: ['invoice', id], queryFn: () => api<Detail>(`invoices/${id}`), refetchInterval: (q) => (q.state.data && isInFlight(q.state.data.invoice.status) ? 4000 : false) });
