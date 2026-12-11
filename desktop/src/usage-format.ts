const exact = new Intl.NumberFormat('en-US');
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

export const compactCount = (value: bigint) => compact.format(value);

// Rounds millionths of a dollar to cents for display. The stored value keeps every digit.
export function dollars(micros: string | bigint) {
  const cents = (BigInt(micros) + 5_000n) / 10_000n;
  return `$${exact.format(cents / 100n)}.${String(cents % 100n).padStart(2, '0')}`;
}
