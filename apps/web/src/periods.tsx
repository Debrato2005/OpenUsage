import { useState } from 'react';
import binary from 'virtual:periods';
import { shiftDay } from '../../../desktop/src/stage/calendar';
import { money, whole } from '../../../desktop/src/rank/field';

type Inputs = { date: string; tokens: string; micros: string | null; retained: boolean }[];
type Unit = 'tokens' | 'micros';
interface Calculator {
  digit: (n: number) => number;
  accept: (later: number) => number;
  direction: () => number;
  group: (kind: number, index: number) => number;
}
let module: WebAssembly.Module | undefined;

function compare(rows: Inputs, unit: Unit, first: string, second: string, length: number) {
  if (!first || !second || shiftDay(first, length) > second || typeof WebAssembly === 'undefined') return null;
  module ??= new WebAssembly.Module(Uint8Array.from(atob(binary), c => c.charCodeAt(0)));
  const calc = new WebAssembly.Instance(module).exports as unknown as Calculator;
  const byDay = new Map<string, string[] | null>();
  for (const row of rows) {
    const values = byDay.get(row.date);
    const value = row[unit];
    if (row.retained || value === null || values === null) byDay.set(row.date, null);
    else if (values) values.push(value);
    else byDay.set(row.date, [value]);
  }
  const number = (kind: number) => {
    const digits = [];
    for (let i = 4; i >= 0; i--) {
      const group = calc.group(kind, i);
      if (group < 0) return null;
      digits.push(String(group).padStart(9, '0'));
    }
    return digits.join('').replace(/^0+(?=\d)/, '');
  };
  const periods = [];
  for (const [index, start] of [first, second].entries()) {
    let count = 0;
    for (let offset = 0; offset < length; offset++) {
      const raw = byDay.get(shiftDay(start, offset));
      if (raw == null) continue;
      for (const value of raw) {
        for (const n of value) if (!calc.digit(Number(n))) return null;
        if (!calc.accept(index)) return null;
      }
      count++;
    }
    periods.push({ start, count, total: count ? number(index) : null });
  }
  const complete = periods.every(p => p.count === length);
  return { periods, direction: calc.direction(), absolute: complete ? number(2) : null, relative: complete ? number(3) : null };
}

export function Periods({ rows, from, to, zone }: { rows: Inputs; from: string; to: string; zone: string }) {
  const [length, setLength] = useState(shiftDay(to, -13) >= from ? 7 : 1);
  const [a, earlier] = useState('');
  const [b, later] = useState('');
  const [unit, measure] = useState<Unit>('tokens');
  const second = b || shiftDay(to, 1 - length);
  const first = a || shiftDay(second, -length);
  const valid = first >= from && shiftDay(second, length - 1) <= to && shiftDay(first, length) <= second;
  let result = null;
  try {
    if (valid) result = compare(rows, unit, first, second, length);
  } catch {
    // A blocked WebAssembly runtime must not take down the rest of the dashboard.
    result = null;
  }
  const format = (value: string | null) => value === null ? 'Not available' : unit === 'tokens' ? whole(value) : money(value);
  const sign = result?.direction === 1 ? '+' : result?.direction === -1 ? '−' : '';
  const ratio = result?.relative?.padStart(2, '0');
  return <section className="periods" aria-label="Period comparison">
    <div className="period-inputs">
      <label>Measure<select value={unit} onChange={e => measure(e.target.value as Unit)}>
        <option value="tokens">Tokens</option><option value="micros">Estimated value</option>
      </select></label>
      <label>Duration<select value={length} onChange={e => { setLength(Number(e.target.value)); earlier(''); later(''); }}>
        {[1, 7, 14, 30, 90].map(n => <option value={n} key={n}>{n === 1 ? '1 day' : n + ' days'}</option>)}
      </select></label>
      <label>Earlier start<input type="date" min={from} max={shiftDay(second, -length)} value={first} onChange={e => earlier(e.target.value)} /></label>
      <label>Later start<input type="date" min={shiftDay(from, length)} max={shiftDay(to, 1 - length)} value={second} onChange={e => later(e.target.value)} /></label>
    </div>
    {!result ? <p role="status">{valid ? 'Comparison unavailable' : 'Two separate periods required'}</p> :
      <dl className="period-values" aria-live="polite">
        {result.periods.map(p => <div key={p.start}><dt>{p.start} – {shiftDay(p.start, length - 1)}</dt>
          <dd>{format(p.total)}<small>{p.count} of {length} days · {zone}</small></dd></div>)}
        <div><dt>Change</dt><dd>{sign && result.absolute !== null && sign}{format(result.absolute)}
          {ratio && <small>{sign}{ratio.slice(0, -1)}.{ratio.slice(-1)}%</small>}</dd></div>
      </dl>}
  </section>;
}
