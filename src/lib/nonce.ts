import { base64 } from '@scure/base';
/** Versioned nonce from the NEAR Intents docs, for the wallet ownership proof. */
const MAGIC = [0x56, 0x28, 0xf6, 0xc6, 0];
const SALT = [0xe1, 0x10, 0xf3, 0x17]; // published production salt
export function sessionNonce(now: Date, deadline: Date): string {
  const out = new Uint8Array(32), v = new DataView(out.buffer);
  out.set(MAGIC, 0);
  out.set(SALT, 5);
  v.setBigUint64(9, BigInt(deadline.getTime()) * 1_000_000n, true);
  v.setBigUint64(17, BigInt(now.getTime()) * 1_000_000n, true);
  crypto.getRandomValues(out.subarray(25));
  return base64.encode(out);
}
/** Empty `intents`: proves ownership and cannot move tokens. */
export function ownershipPayload(address: string, now = new Date()): string {
  const deadline = new Date(now.getTime() + 5 * 60_000);
  return JSON.stringify({ signer_id: address.toLowerCase(), verifying_contract: 'intents.near', deadline: deadline.toISOString(), nonce: sessionNonce(now, deadline), intents: [] });
}
