/** Amounts are integers in base units (bigint) everywhere except at the edges. */
export function parseAmount(text: string, decimals: number): bigint {
  const m = /^(\d{1,15})(?:\.(\d+))?$/.exec(text.trim());
  if (!m) throw new Error('Enter an amount such as 1250.50');
  const frac = m[2] ?? '';
  if (frac.length > decimals) throw new Error(`Use at most ${decimals} decimal places`);
  return BigInt(m[1]! + frac.padEnd(decimals, '0'));
}

export function formatAmount(units: bigint | string, decimals: number, maxFraction = decimals): string {
  const n = BigInt(units);
  const sign = n < 0n ? '-' : '';
  const digits = (n < 0n ? -n : n).toString().padStart(decimals + 1, '0');
  const whole = digits.slice(0, -decimals || undefined).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const frac = decimals ? digits.slice(-decimals).slice(0, maxFraction).replace(/0+$/, '') : '';
  return sign + whole + (frac ? `.${frac}` : '');
}

/** Rescale between assets with different decimals, rounding up. */
export function rescaleUp(units: bigint, from: number, to: number): bigint {
  if (to >= from) return units * 10n ** BigInt(to - from);
  const d = 10n ** BigInt(from - to);
  return (units + d - 1n) / d;
}

/** Cost above face value, for a stablecoin pair, in source base units. */
export function impliedCost(amountIn: bigint, sourceDecimals: number, amountOut: bigint, destDecimals: number): bigint {
  return amountIn - rescaleUp(amountOut, destDecimals, sourceDecimals);
}
