export interface QuoteWant {
  originAsset: string; destinationAsset: string; swapType: string; amount: string; refundTo: string; refundType: string;
  depositType: string; recipient: string; recipientType: string; confidentiality: string; slippageTolerance: number;
}
export interface QuoteResponse {
  quote: { amountIn: string; minAmountIn: string; amountOut: string; minAmountOut: string; depositAddress?: string; depositMemo?: string; deadline?: string; timeEstimate: number; withdrawFee?: string; refundFee?: string };
  quoteRequest: Record<string, unknown>;
  signature: string; timestamp: string; correlationId: string;
}
const uint = /^\d+$/;

/** Every reason to refuse a quote. A public quote is refused, never used as a fallback. */
export function assertQuote(res: QuoteResponse, want: QuoteWant, opts: { minimumOut: bigint; dry: boolean; verifySignature: (r: QuoteResponse) => boolean }) {
  const q = res?.quote, r = res?.quoteRequest;
  if (!q || !r || !uint.test(q.amountIn) || !uint.test(q.amountOut) || !uint.test(q.minAmountOut)) throw new Error('Malformed quote');
  if (r.confidentiality !== 'basic' && r.confidentiality !== 'advanced') throw new Error('Quote is not confidential; refusing to continue');
  for (const [k, v] of Object.entries(want)) if (r[k] !== v) throw new Error(`Quote does not match the request (${k})`);
  if (!opts.verifySignature(res)) throw new Error('Quote signature is invalid');
  if (BigInt(q.minAmountOut) < opts.minimumOut) throw new Error('Quote is below the agreed minimum');
  if (BigInt(q.amountIn) <= 0n) throw new Error('Malformed quote');
  if (!opts.dry) {
    if (!q.depositAddress || !q.deadline) throw new Error('Quote has no payment address');
    if (q.depositMemo) throw new Error('This route needs a memo, which is not supported');
    if (!(new Date(q.deadline) > new Date())) throw new Error('Quote has expired');
  }
  return q;
}
