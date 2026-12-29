export type Json = string | number | boolean | null | Json[] | { [k: string]: Json };
/** Deterministic JSON: sorted keys, no whitespace. */
export function canonicalize(v: Json): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonicalize).join(',')}]`;
  return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonicalize(v[k]!)}`).join(',')}}`;
}
/** WebCrypto, so browser, server and script all compute the same digest. */
export async function sha256Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
