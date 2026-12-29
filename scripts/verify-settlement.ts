/**
 * Verifies a QuietInvoice settlement without trusting the website's answer.
 *
 *   npm run verify -- receipt.json --app https://host [--json]     full check
 *   npm run verify -- <receiptId> --app https://host [--json]      published payments only
 *
 * The payout is read directly from the destination chain. The private source leg has no
 * public record, so it is always reported as not publicly verifiable.
 * Exit codes: 0 verified, 1 verification failed, 2 could not be checked.
 */
import { existsSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { createPublicClient, erc20Abi, http, parseEventLogs, type Hex } from 'viem';
import { ASSETS, CHAINS, txUrl, type ChainKey } from '../src/lib/assets';
import { verifyTransfer } from '../src/lib/evidence';
import { formatAmount } from '../src/lib/money';
import { checkReceiptFile } from '../src/lib/receipt';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { app: { type: 'string' }, json: { type: 'boolean' } } });
const RPC: Record<ChainKey, string> = { bsc: process.env.RPC_BSC ?? 'https://bsc-dataseed.bnbchain.org', base: process.env.RPC_BASE ?? 'https://mainnet.base.org', arbitrum: process.env.RPC_ARBITRUM ?? 'https://arb1.arbitrum.io/rpc' };
interface Result { result: 'SUCCESS' | 'FAILED' | 'INCONCLUSIVE'; reasons: string[]; [k: string]: unknown }
const client = (k: ChainKey) => createPublicClient({ transport: http(RPC[k], { timeout: 20_000 }) });
const SOURCE = { sourceTransaction: 'PRIVATE: stated by the receipt, not publicly verifiable' };
async function registered(id: string) {
  const r = await fetch(new URL(`/api/verify/${encodeURIComponent(id)}`, values.app), { signal: AbortSignal.timeout(30_000) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`The app answered ${r.status}`);
  return (await r.json()) as { receiptHash: string; integrity: boolean; transaction: { chain: ChainKey; hash: Hex } | null };
}
async function fromFile(path: string): Promise<Result> {
  let input: unknown;
  try { input = JSON.parse(readFileSync(path, 'utf8')); } catch { return { result: 'FAILED', reasons: ['Not a JSON receipt'] }; }
  const c = await checkReceiptFile(input);
  if (!c.ok) return { result: 'FAILED', reasons: ['Receipt contents do not match the receipt hash'], receiptIntegrity: 'INVALID' };
  const r = c.receipt, chain = (Object.keys(CHAINS) as ChainKey[]).find((k) => CHAINS[k].id === r.destination.chainId);
  const known = Object.values(ASSETS).find((a) => a.chain === chain && a.contract === r.destination.contract.toLowerCase() && a.symbol === r.destination.symbol && a.decimals === r.destination.decimals);
  if (!chain || !known) return { result: 'FAILED', reasons: ['Destination asset is not a supported token contract'], receiptIntegrity: 'VALID' };
  const reasons: string[] = [], cl = client(chain);
  if ((await cl.getChainId()) !== CHAINS[chain].id) return { result: 'INCONCLUSIVE', reasons: ['The RPC endpoint serves a different network'] };
  const ev = await verifyTransfer(cl, r.destinationTxHash as Hex, { token: known.contract, recipient: r.recipient as Hex, minimum: BigInt(r.minimumRequired), confirmations: CHAINS[chain].confirmations });
  if (!ev.ok) reasons.push(ev.reason);
  else if (ev.amount.toString() !== r.amountReceived) reasons.push('On-chain amount differs from the receipt');
  // Anyone can write a self-consistent file around a stranger's transfer, so issuance must be confirmed too.
  let issued = 'NOT CHECKED (pass --app)';
  if (values.app) { const reg = await registered(r.receiptId); issued = reg?.receiptHash === c.hash ? 'YES' : 'NO'; if (issued === 'NO') reasons.push('The app has no matching receipt on record'); }
  const result = reasons.length ? 'FAILED' : values.app ? 'SUCCESS' : 'INCONCLUSIVE';
  if (result === 'INCONCLUSIVE') reasons.push('The payout is real, but this file alone does not prove QuietInvoice issued it. Pass --app <url>.');
  return {
    result, reasons, invoiceCommitment: r.invoiceCommitment, sourceNetwork: `NEAR Confidential Intents (${r.source.symbol} from ${r.source.network})`, ...SOURCE,
    destinationNetwork: CHAINS[chain].name, destinationTransaction: r.destinationTxHash, explorer: txUrl(chain, r.destinationTxHash), assetContract: known.contract, recipient: r.recipient,
    settlementAmount: ev.ok ? `${formatAmount(ev.amount, known.decimals)} ${known.symbol}` : 'UNCONFIRMED', receiptHash: c.hash, receiptIntegrity: 'VALID', issuedByApp: issued,
    protocolSettlement: ev.ok ? 'CONFIRMED (destination payout)' : 'NOT CONFIRMED',
  };
}
async function fromId(id: string): Promise<Result> {
  if (!values.app) return { result: 'INCONCLUSIVE', reasons: ['A receipt ID needs --app <url>; or pass a receipt file'] };
  const reg = await registered(id);
  if (!reg) return { result: 'FAILED', reasons: ['No settlement has this receipt ID'] };
  if (!reg.transaction) return { result: 'INCONCLUSIVE', reasons: ['The business has not published this payout. Use the receipt file.'], receiptHash: reg.receiptHash };
  const { chain, hash } = reg.transaction, tx = await client(chain).getTransactionReceipt({ hash }).catch(() => null);
  const tokens = Object.values(ASSETS).filter((a) => a.chain === chain);
  const paid = tx?.status === 'success' ? parseEventLogs({ abi: erc20Abi, eventName: 'Transfer', logs: tx.logs }).filter((l) => tokens.some((t) => t.contract === l.address.toLowerCase())) : [];
  const ok = reg.integrity && paid.length > 0;
  return { result: ok ? 'SUCCESS' : 'FAILED', reasons: ok ? [] : ['No successful supported-token transfer at the published transaction'], scope: 'Published transaction exists and moved a supported token. Recipient, amount and invoice need the receipt file.', ...SOURCE, destinationNetwork: CHAINS[chain].name, destinationTransaction: hash, explorer: txUrl(chain, hash), receiptHash: reg.receiptHash, receiptIntegrity: `${reg.integrity ? 'VALID' : 'INVALID'} (reported by the app)`, protocolSettlement: ok ? 'CONFIRMED (destination payout)' : 'NOT CONFIRMED' };
}
const arg = positionals[0];
let out: Result;
if (!arg) out = { result: 'INCONCLUSIVE', reasons: ['Usage: npm run verify -- <receipt.json | receiptId> [--app https://host] [--json]'] };
else if (arg.endsWith('.json') && !existsSync(arg)) out = { result: 'INCONCLUSIVE', reasons: [`File not found: ${arg}`] };
else out = await (existsSync(arg) ? fromFile(arg) : fromId(arg)).catch((e: Error): Result => ({ result: 'INCONCLUSIVE', reasons: [`Could not complete the check: ${e.message.split('\n')[0]}`] }));
if (values.json) console.log(JSON.stringify({ ...out, checkedAt: new Date().toISOString() }, null, 2));
else {
  console.log(`VERIFICATION RESULT: ${out.result}\n`);
  for (const [k, v] of Object.entries(out)) if (k !== 'result' && k !== 'reasons') console.log(`${k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase())}: ${v}`);
  for (const r of out.reasons) console.log(`Reason: ${r}`);
}
process.exitCode = { SUCCESS: 0, FAILED: 1, INCONCLUSIVE: 2 }[out.result];
