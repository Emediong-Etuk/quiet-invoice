import { base58 } from '@scure/base';
import { z } from 'zod';

const TREASURY = 'imt:51e8f94d77b5e90dc9852ca6113771e11e8382ce69473a75e313e41665de7cbe:';
const payload = z.strictObject({
  verifying_contract: z.literal('intents.far'),
  signer_id: z.string(),
  deadline: z.iso.datetime(),
  nonce: z.string().min(40),
  intents: z.tuple([z.strictObject({ intent: z.literal('transfer'), receiver_id: z.string(), tokens: z.record(z.string(), z.string()) })]),
});

/**
 * Proves the text a wallet is about to sign does one thing: move exactly `amountIn` of
 * the agreed asset to this quote's address. Runs on the server and again in the browser.
 */
export function assertPaymentPayload(text: string, want: { signer: string; depositAddress: string; assetId: string; amountIn: string }) {
  let parsed;
  try {
    parsed = payload.parse(JSON.parse(text));
  } catch {
    throw new Error('Unexpected signing request; nothing was signed');
  }
  const t = parsed.intents[0];
  const tokens = Object.entries(t.tokens);
  if (parsed.signer_id !== want.signer.toLowerCase()) throw new Error('Signing request is for a different wallet');
  if (t.receiver_id !== want.depositAddress) throw new Error('Signing request pays a different address');
  if (tokens.length !== 1 || tokens[0]![0] !== TREASURY + want.assetId) throw new Error('Signing request moves a different asset');
  if (tokens[0]![1] !== want.amountIn) throw new Error('Signing request moves a different amount');
  if (new Date(parsed.deadline) <= new Date()) throw new Error('Signing request has expired');
  return parsed;
}

/** Wallet hex signature -> `secp256k1:<base58>` with a 0/1 recovery byte. */
export function encodeErc191Signature(hex: string): string {
  if (!/^0x[0-9a-fA-F]{130}$/.test(hex)) throw new Error('This wallet returned a signature type NEAR Intents does not accept');
  const b = Uint8Array.from(hex.slice(2).match(/../g)!, (x) => parseInt(x, 16));
  if (b[64]! >= 27) b[64] = b[64]! - 27;
  if (b[64]! > 1) throw new Error('Invalid signature recovery byte');
  return `secp256k1:${base58.encode(b)}`;
}
