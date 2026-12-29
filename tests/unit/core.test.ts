import { describe, expect, it } from 'vitest';
import { recoverMessageAddress } from 'viem';
import { base58, base64 } from '@scure/base';
import { canonicalize } from '@/lib/canonical';
import { assertPaymentPayload, encodeErc191Signature } from '@/lib/intent';
import { formatAmount, impliedCost, parseAmount, rescaleUp } from '@/lib/money';
import { ownershipPayload } from '@/lib/nonce';
import { assertQuote, type QuoteResponse, type QuoteWant } from '@/lib/quote';
import { checkReceiptFile, hashReceipt, type ReceiptBody } from '@/lib/receipt';
import { invoiceInput } from '@/lib/schema';
import { assertTransition, canTransition, isEditable, isInFlight, STATUSES } from '@/lib/state';
import { invoice, wallet } from '../helpers';

describe('amounts', () => {
  it('parses exactly at any precision', () => {
    expect(parseAmount('1250.50', 6)).toBe(1_250_500_000n);
    expect(parseAmount('0.000000000000000001', 18)).toBe(1n);
    expect(parseAmount('123456789012345', 18)).toBe(123456789012345n * 10n ** 18n);
  });
  it.each(['', '-1', '1e5', '1,000', '.5', '1.', '0x10', 'NaN', '1.0000001', ' '])('rejects %j', (s) => expect(() => parseAmount(s, 6)).toThrow());
  it('formats without rounding up', () => {
    expect(formatAmount('1250500000', 6)).toBe('1,250.5');
    expect(formatAmount(1999999n, 6, 2)).toBe('1.99');
    expect(formatAmount(0n, 18)).toBe('0');
    expect(formatAmount(-5n, 1)).toBe('-0.5');
  });
  it('rescales up and computes cost across decimals', () => {
    expect(rescaleUp(1n, 18, 6)).toBe(1n);
    expect(rescaleUp(5_000_000n, 6, 18)).toBe(5n * 10n ** 18n);
    expect(impliedCost(5_010_000_000_000_000_000n, 18, 5_000_000n, 6)).toBe(10_000_000_000_000_000n);
  });
});
describe('invoice validation', () => {
  it('accepts a valid invoice', () => expect(invoiceInput.safeParse(invoice()).success).toBe(true));
  it.each([
    ['bad address', { supplierAddress: '0x123' }], ['bad checksum', { supplierAddress: '0xE227EDF9224F94cF21f1B3D0266C2ea49Ed7941a' }], ['zero amount', { amount: '0' }],
    ['minimum above amount', { minimum: '6' }], ['past deadline', { dueAt: '2020-01-01T00:00:00Z' }], ['unknown asset', { destination: 'usdc-solana' }], ['no reference', { reference: ' ' }], ['too precise', { amount: '1.1234567' }],
  ])('rejects %s', (_n, o) => expect(invoiceInput.safeParse(invoice(o)).success).toBe(false));
});
describe('state machine', () => {
  it('never settles without evidence, from any state', () => { for (const s of STATUSES) expect(() => assertTransition(s, 'SETTLED')).toThrow(); });
  it('settles in-flight payments with evidence', () => expect(() => assertTransition('PROCESSING', 'SETTLED', { settlementEvidence: { verified: true, txHash: '0x1' } })).not.toThrow());
  it.each(['DRAFT', 'OPEN', 'QUOTED', 'AWAITING_AUTHORIZATION', 'EXPIRED', 'REFUNDED', 'CANCELLED'] as const)('%s cannot become settled at all', (s) => expect(canTransition(s, 'SETTLED')).toBe(false));
  it('cannot cancel, edit or reopen money in flight', () => {
    for (const s of STATUSES.filter(isInFlight)) { expect(canTransition(s, 'CANCELLED')).toBe(false); expect(canTransition(s, 'OPEN')).toBe(false); expect(isEditable(s)).toBe(false); }
  });
  it('treats settled and cancelled as final', () => { for (const s of STATUSES) { expect(canTransition('SETTLED', s)).toBe(false); expect(canTransition('CANCELLED', s)).toBe(false); } });
});
describe('quote checks', () => {
  const want: QuoteWant = { swapType: 'EXACT_OUTPUT', slippageTolerance: 100, originAsset: 'a', destinationAsset: 'b', amount: '5', depositType: 'x', refundType: 'x', refundTo: 'me', recipientType: 'y', recipient: 'sup', confidentiality: 'advanced' };
  const res = (q = {}, r = {}): QuoteResponse => ({ quote: { amountIn: '6', minAmountIn: '5', amountOut: '5', minAmountOut: '5', depositAddress: 'd', deadline: new Date(Date.now() + 1e6).toISOString(), timeEstimate: 1, ...q }, quoteRequest: { ...want, ...r }, signature: '', timestamp: '', correlationId: '' });
  const run = (r: QuoteResponse, ok = true) => () => assertQuote(r, want, { minimumOut: 5n, dry: false, verifySignature: () => ok });
  it('accepts a matching confidential quote', () => expect(run(res())).not.toThrow());
  it.each([
    ['public mode', res({}, { confidentiality: 'public' }), /not confidential/], ['missing mode', res({}, { confidentiality: undefined }), /not confidential/], ['weaker mode', res({}, { confidentiality: 'basic' }), /match/],
    ['swapped recipient', res({}, { recipient: 'evil' }), /recipient/], ['wrong asset', res({}, { destinationAsset: 'z' }), /destinationAsset/], ['below minimum', res({ minAmountOut: '4' }), /minimum/],
    ['expired', res({ deadline: '2020-01-01T00:00:00Z' }), /expired/], ['no address', res({ depositAddress: undefined }), /address/], ['memo', res({ depositMemo: 'm' }), /memo/], ['non-numeric', res({ amountIn: '6.5' }), /Malformed/],
  ])('refuses %s', (_n, r, m) => expect(run(r)).toThrow(m));
  it('refuses a bad signature', () => expect(run(res(), false)).toThrow(/signature/));
  it('refuses an empty response', () => expect(run({} as QuoteResponse)).toThrow(/Malformed/));
});
describe('signing payload checks', () => {
  // Shape recorded from the live API on 29 December 2026.
  const T = 'imt:51e8f94d77b5e90dc9852ca6113771e11e8382ce69473a75e313e41665de7cbe:';
  const want = { signer: '0xAB', depositAddress: 'dep', assetId: 'nep141:x', amountIn: '7' };
  const make = (o: object = {}, t: object = {}) => JSON.stringify({ verifying_contract: 'intents.far', signer_id: '0xab', deadline: new Date(Date.now() + 1e6).toISOString(), nonce: 'n'.repeat(44), intents: [{ intent: 'transfer', receiver_id: 'dep', tokens: { [`${T}nep141:x`]: '7' }, ...t }], ...o });
  it('accepts the exact payment', () => expect(() => assertPaymentPayload(make(), want)).not.toThrow());
  it.each([
    ['other receiver', make({}, { receiver_id: 'evil' })], ['other amount', make({}, { tokens: { [`${T}nep141:x`]: '8' } })], ['other asset', make({}, { tokens: { [`${T}nep141:y`]: '7' } })],
    ['second token', make({}, { tokens: { [`${T}nep141:x`]: '7', z: '1' } })], ['other intent', make({}, { intent: 'ft_withdraw' })], ['two intents', make({ intents: [1, 2] })], ['no intents', make({ intents: [] })],
    ['other contract', make({ verifying_contract: 'intents.near' })], ['other signer', make({ signer_id: '0xcd' })], ['expired', make({ deadline: '2020-01-01T00:00:00.000Z' })], ['extra field', make({ extra: 1 })], ['hidden memo', make({}, { memo: 'x' })], ['not JSON', 'hello'],
  ])('refuses %s', (_n, p) => expect(() => assertPaymentPayload(p, want)).toThrow());
  it('encodes signatures with a 0/1 recovery byte', async () => {
    const { a } = wallet(), sig = await a.signMessage({ message: 'x' }), out = encodeErc191Signature(sig);
    const bytes = base58.decode(out.replace('secp256k1:', ''));
    expect(bytes.length).toBe(65); expect(bytes[64]).toBeLessThan(2);
    expect(await recoverMessageAddress({ message: 'x', signature: sig })).toBe(a.address);
    expect(() => encodeErc191Signature('0x1234')).toThrow();
  });
  it('builds an ownership proof that cannot move tokens', () => {
    const p = JSON.parse(ownershipPayload('0xAB', '252812b3')), n = base64.decode(p.nonce);
    expect(p.intents).toEqual([]); expect(p.signer_id).toBe('0xab'); expect(n.length).toBe(32); expect([...n.slice(0, 9)]).toEqual([0x56, 0x28, 0xf6, 0xc6, 0, 0x25, 0x28, 0x12, 0xb3]); expect(() => ownershipPayload('0xAB', 'zz')).toThrow();
  });
});
describe('receipts', () => {
  const ref = { symbol: 'USDC', network: 'Base', chainId: 8453, contract: `0x${'1'.repeat(40)}`, decimals: 6 };
  const receipt: ReceiptBody = { version: 1, receiptId: 'r', invoiceId: 'i', invoiceReference: 'A', invoiceCommitment: 'a'.repeat(64), status: 'SETTLED', confidentiality: 'advanced', source: ref, destination: ref, recipient: ref.contract, amountPaid: '6', amountReceived: '5', minimumRequired: '5', costAboveFaceValue: '1', destinationTxHash: `0x${'b'.repeat(64)}`, destinationBlock: '1', protocolDepositAddress: 'd', protocolIntentHash: null, settledAt: 'x', verifiedAt: 'y', verification: { destination: 'Read from the destination chain by RPC', privateLeg: 'Reported by the 1Click API; not publicly verifiable' }, salt: 'c'.repeat(64) };
  it('ignores key order', async () => { expect(canonicalize({ b: 1, a: [null, { d: 1, c: 2 }] })).toBe('{"a":[null,{"c":2,"d":1}],"b":1}'); expect(await hashReceipt(Object.fromEntries(Object.entries(receipt).reverse()) as ReceiptBody)).toBe(await hashReceipt(receipt)); });
  it('accepts an untouched receipt', async () => expect((await checkReceiptFile({ receipt, hash: await hashReceipt(receipt) })).ok).toBe(true));
  it.each(['amountReceived', 'recipient', 'destinationTxHash', 'invoiceReference'] as const)('detects a changed %s', async (k) => {
    const v = { amountReceived: '9', recipient: `0x${'2'.repeat(40)}`, destinationTxHash: `0x${'d'.repeat(64)}`, invoiceReference: 'B' }[k];
    expect((await checkReceiptFile({ receipt: { ...receipt, [k]: v }, hash: await hashReceipt(receipt) })).ok).toBe(false);
  });
  it('rejects junk', async () => expect((await checkReceiptFile({ a: 1 })).ok).toBe(false));
});
