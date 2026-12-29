import { erc20Abi, isAddressEqual, parseEventLogs, type PublicClient, type Hex } from 'viem';

export interface TransferExpectation {
  token: Hex;
  recipient: Hex;
  minimum: bigint;
  confirmations: number;
  /** Rejects an older payment being presented as this one. */
  notBefore?: Date;
}
export type EvidenceResult =
  | { ok: true; txHash: Hex; amount: bigint; block: bigint; timestamp: Date; confirmations: bigint }
  | { ok: false; retry: boolean; reason: string };

type Reader = Pick<PublicClient, 'getTransactionReceipt' | 'getBlockNumber' | 'getBlock'>;

/** Reads the transaction itself; nothing the caller claims about it is trusted. */
export async function verifyTransfer(client: Reader, txHash: Hex, want: TransferExpectation): Promise<EvidenceResult> {
  let receipt;
  try {
    receipt = await client.getTransactionReceipt({ hash: txHash });
  } catch {
    return { ok: false, retry: true, reason: 'Transaction not found on the destination chain yet' };
  }
  if (receipt.status !== 'success') return { ok: false, retry: false, reason: 'The transaction reverted' };
  const amount = parseEventLogs({ abi: erc20Abi, eventName: 'Transfer', logs: receipt.logs })
    .filter((l) => isAddressEqual(l.address, want.token) && isAddressEqual(l.args.to, want.recipient))
    .reduce((sum, l) => sum + l.args.value, 0n);
  if (amount === 0n) return { ok: false, retry: false, reason: 'No transfer of the agreed asset to the supplier in this transaction' };
  if (amount < want.minimum) return { ok: false, retry: false, reason: 'The supplier received less than the agreed minimum' };
  const [head, block] = await Promise.all([client.getBlockNumber(), client.getBlock({ blockNumber: receipt.blockNumber })]);
  const confirmations = head - receipt.blockNumber + 1n;
  if (confirmations < BigInt(want.confirmations)) return { ok: false, retry: true, reason: `Waiting for confirmations (${confirmations} of ${want.confirmations})` };
  const timestamp = new Date(Number(block.timestamp) * 1000);
  if (want.notBefore && timestamp < want.notBefore) return { ok: false, retry: false, reason: 'The transaction is older than this payment' };
  return { ok: true, txHash, amount, block: receipt.blockNumber, timestamp, confirmations };
}
