// The app is in English only. The first Intl call loads the tables of every language and delays the first picture, so these formats are written out. They give the same text as Intl for en-US.
const grouped = (value: bigint | number) => String(value).replace(/\B(?=(\d{3})+$)/g, ',');
/** Every digit of a whole number. */
export const exact = { format: grouped };

const units = ['', 'K', 'M', 'B', 'T'];
/** A short count with at most one decimal, rounded half up. */
export function compactCount(value: bigint) {
  const size = value < 0n ? -value : value;
  let step = 0, unit = 1n;
  while (step < units.length - 1 && size * 20n >= unit * 19_999n) { step++; unit *= 1000n; }
  const tenths = (size * 10n + unit / 2n) / unit, whole = tenths / 10n;
  return `${value < 0n ? '-' : ''}${whole < 10_000n ? whole : grouped(whole)}${tenths % 10n ? `.${tenths % 10n}` : ''}${units[step]}`;
}

// Rounds millionths of a dollar to cents for display. The stored value keeps every digit.
/** A positive value that would round to $0.00 says so, because a measured zero is not the same. */
export function dollars(micros: string | bigint) {
  const cents = (BigInt(micros) + 5_000n) / 10_000n;
  if (cents === 0n && BigInt(micros) > 0n) return '<$0.01';
  return `$${grouped(cents / 100n)}.${String(cents % 100n).padStart(2, '0')}`;
}
/** Every stored digit of an estimate, and always its cents. */
export function exactDollars(micros: string | bigint) {
  const digits = String(micros).padStart(7, '0');
  return `$${grouped(BigInt(digits.slice(0, -6)))}.${digits.slice(-6).replace(/0{1,4}$/, '')}`;
}

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** The names of a saved day such as 2026-12-20. They count from the end, because a year after 9999 has more digits. */
export const monthName = (date: string) => months[Number(date.slice(-5, -3)) - 1]!;
export const monthDay = (date: string) => `${monthName(date)} ${Number(date.slice(-2))}`;
export const monthYear = (date: string) => `${monthName(date)} ${date.slice(0, 4)}`;
export const dayName = (date: string) => `${weekdays[new Date(`${date}T00:00:00Z`).getUTCDay()]}, ${monthDay(date)}, ${date.slice(0, 4)}`;
