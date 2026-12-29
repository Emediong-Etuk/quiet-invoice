export const STATUSES = [
  'DRAFT', 'OPEN', 'QUOTED', 'AWAITING_AUTHORIZATION', 'SOURCE_SUBMITTED', 'SOURCE_CONFIRMED',
  'PROCESSING', 'SETTLED', 'REFUND_PENDING', 'REFUNDED', 'FAILED', 'EXPIRED', 'CANCELLED',
] as const;
export type Status = (typeof STATUSES)[number];

/**
 * SETTLED is reachable only while a payment is in flight, plus a recovery path from
 * FAILED for a payout the protocol reported late. Both need chain evidence.
 */
const NEXT: Record<Status, readonly Status[]> = {
  DRAFT: ['OPEN', 'CANCELLED'],
  OPEN: ['DRAFT', 'QUOTED', 'EXPIRED', 'CANCELLED'],
  QUOTED: ['OPEN', 'QUOTED', 'AWAITING_AUTHORIZATION', 'EXPIRED', 'CANCELLED'],
  AWAITING_AUTHORIZATION: ['OPEN', 'QUOTED', 'SOURCE_SUBMITTED', 'EXPIRED', 'CANCELLED'],
  SOURCE_SUBMITTED: ['SOURCE_CONFIRMED', 'PROCESSING', 'SETTLED', 'REFUND_PENDING', 'REFUNDED', 'FAILED'],
  SOURCE_CONFIRMED: ['PROCESSING', 'SETTLED', 'REFUND_PENDING', 'REFUNDED', 'FAILED'],
  PROCESSING: ['SETTLED', 'REFUND_PENDING', 'REFUNDED', 'FAILED'],
  REFUND_PENDING: ['SETTLED', 'REFUNDED', 'FAILED'],
  REFUNDED: ['OPEN', 'CANCELLED'],
  FAILED: ['SETTLED', 'REFUNDED'],
  EXPIRED: ['OPEN', 'CANCELLED'],
  SETTLED: [],
  CANCELLED: [],
};

export const canTransition = (from: Status, to: Status) => NEXT[from].includes(to);

export interface TransitionContext {
  /** Set only by the verifier after reading the destination chain. */
  settlementEvidence?: { verified: true; txHash: string };
}
export function assertTransition(from: Status, to: Status, ctx: TransitionContext = {}) {
  if (!canTransition(from, to)) throw new Error(`Invalid transition ${from} -> ${to}`);
  if (to === 'SETTLED' && !(ctx.settlementEvidence?.verified && ctx.settlementEvidence.txHash))
    throw new Error('SETTLED requires verified destination evidence');
}

/** Terms can change only before anything has been submitted. */
export const isEditable = (s: Status) => ['DRAFT', 'OPEN', 'EXPIRED', 'REFUNDED'].includes(s);
export const isCancellable = (s: Status) => canTransition(s, 'CANCELLED');
export const isPayable = (s: Status) => ['OPEN', 'QUOTED', 'AWAITING_AUTHORIZATION'].includes(s);
/** Money may be moving: never start another payment. */
export const isInFlight = (s: Status) => ['SOURCE_SUBMITTED', 'SOURCE_CONFIRMED', 'PROCESSING', 'REFUND_PENDING'].includes(s);

export const FILTERS = {
  all: STATUSES,
  pending: ['DRAFT', 'OPEN', 'QUOTED', 'AWAITING_AUTHORIZATION'],
  processing: ['SOURCE_SUBMITTED', 'SOURCE_CONFIRMED', 'PROCESSING', 'REFUND_PENDING'],
  settled: ['SETTLED'],
  failed: ['FAILED'],
  expired: ['EXPIRED'],
  refunded: ['REFUNDED'],
} as const satisfies Record<string, readonly Status[]>;
export type Filter = keyof typeof FILTERS;

export const STATUS_LABEL: Record<Status, string> = {
  DRAFT: 'Draft', OPEN: 'Ready to pay', QUOTED: 'Quoted', AWAITING_AUTHORIZATION: 'Waiting for signature',
  SOURCE_SUBMITTED: 'Submitted', SOURCE_CONFIRMED: 'Funds received', PROCESSING: 'Settling', SETTLED: 'Settled',
  REFUND_PENDING: 'Refund pending', REFUNDED: 'Refunded', FAILED: 'Needs attention', EXPIRED: 'Expired', CANCELLED: 'Cancelled',
};
