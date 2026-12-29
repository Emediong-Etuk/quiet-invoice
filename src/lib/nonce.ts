import { base64 } from '@scure/base';
/** The contract rotates its salt, so callers read it live (see deps().salt). */
/** Versioned nonce from the NEAR Intents docs, for the wallet ownership proof. */
const MAGIC = [0x56, 0x28, 0xf6, 0xc6, 0];
export function sessionNonce(now: Date, deadline: Date, salt: string): string {
  const out = new Uint8Array(32), v = new DataView(out.buffer);
  out.set(MAGIC, 0);
  if (!/^[0-9a-f]{8}$/.test(salt)) throw new Error('Unexpected salt');
  out.set(salt.match(/../g)!.map((h) => parseInt(h, 16)), 5);
  v.setBigUint64(9, BigInt(deadline.getTime()) * 1_000_000n, true);
  v.setBigUint64(17, BigInt(now.getTime()) * 1_000_000n, true);
  crypto.getRandomValues(out.subarray(25));
  return base64.encode(out);
}
/** Empty `intents`: proves ownership and cannot move tokens. */
export function ownershipPayload(address: string, salt: string, now = new Date()): string {
  const deadline = new Date(now.getTime() + 5 * 60_000);
  return JSON.stringify({ signer_id: address.toLowerCase(), verifying_contract: 'intents.near', deadline: deadline.toISOString(), nonce: sessionNonce(now, deadline, salt), intents: [] });
}
