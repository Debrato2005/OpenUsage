import { useMemo, useState } from 'react';
import binary from 'virtual:periods';
import { localLogToolTints, orderedTools, type LocalLogTool } from '../../../desktop/src/local-tools';
import { KeyBoard } from '../../../desktop/src/machine/board';
import { Frame } from '../../../desktop/src/machine/parts';
import { shiftDay } from '../../../desktop/src/stage/calendar';
import { money, whole } from '../../../desktop/src/rank/field';
import { monthDay } from '../../../desktop/src/usage-format';
import { dayColumns, type BoardDay } from './boards';
import { Display, Lamps } from './parts';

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
  if (!first || !second || first > shiftDay(second, -length) || typeof WebAssembly === 'undefined') return null;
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

type Source = { tool: LocalLogTool; rows: Inputs };
/** The complete amounts of one day by tool, or null when a part of the day is unknown. */
function amounts(sources: Source[], date: string, unit: Unit) {
  const byTool = new Map<LocalLogTool, bigint>();
  for (const { tool, rows } of sources) for (const row of rows) {
    if (row.date !== date) continue;
    const value = row[unit];
    if (row.retained || value === null) return null;
    byTool.set(tool, (byTool.get(tool) ?? 0n) + BigInt(value));
  }
  return byTool.size ? orderedTools([...byTool.keys()]).map(tool => ({ ink: String(localLogToolTints[tool]), amount: byTool.get(tool)! })) : null;
}

export function Periods({ rows, from, to, zone, sources }: { rows: Inputs; from: string; to: string; zone: string; sources: Source[] }) {
  const [length, setLength] = useState(shiftDay(to, -13) >= from ? 7 : 1);
  const [a, earlier] = useState('');
  const [b, later] = useState('');
  const [unit, measure] = useState<Unit>('tokens');
  const second = b || shiftDay(to, 1 - length);
  const first = a || shiftDay(second, -length);
  const valid = first >= from && second <= shiftDay(to, 1 - length) && first <= shiftDay(second, -length);
  let result = null;
  try {
    if (valid) result = compare(rows, unit, first, second, length);
  } catch {
    // A blocked WebAssembly runtime must not take down the rest of the dashboard.
    result = null;
  }
  const make = useMemo(() => dayColumns(Array.from({ length }, (_, offset): BoardDay => ({
    parts: amounts(sources, shiftDay(second, offset), unit),
    before: amounts(sources, shiftDay(first, offset), unit)?.reduce((sum, part) => sum + part.amount, 0n) ?? null,
  }))), [sources, first, second, length, unit]);
  const format = (value: string | null) => value === null ? 'Not available' : unit === 'tokens' ? whole(value) : money(value);
  const sign = result?.direction === 1 ? '+' : result?.direction === -1 ? '−' : '';
  const ratio = result?.relative?.padStart(2, '0');
  return <section className="periods" aria-label="Period comparison">
    <div className="fields">
      <label>Measure<select value={unit} onChange={e => measure(e.target.value as Unit)}>
        <option value="tokens">Tokens</option><option value="micros">Estimated value</option>
      </select></label>
      <label>Duration<select value={length} onChange={e => { setLength(Number(e.target.value)); earlier(''); later(''); }}>
        {[1, 7, 14, 30, 90].map(n => <option value={n} key={n}>{n === 1 ? '1 day' : n + ' days'}</option>)}
      </select></label>
      <label>Earlier start<input type="date" min={from} max={shiftDay(second, -length)} value={first} onChange={e => earlier(e.target.value)} /></label>
      <label>Later start<input type="date" min={shiftDay(from, length)} max={shiftDay(to, 1 - length)} value={second} onChange={e => later(e.target.value)} /></label>
    </div>
    {!result ? <p role="status" className="muted">{valid ? 'Comparison unavailable' : 'Two separate periods required'}</p> :
      <><dl className="displays plate" aria-live="polite">
        {result.periods.map((p, index) => <Display key={p.start} name={<><i className="period-mark" data-before={index === 0 || undefined} aria-hidden="true" />{monthDay(p.start)} to {monthDay(shiftDay(p.start, length - 1))}</>}
          value={format(p.total)}><small>{p.count} of {length} days · {zone}</small></Display>)}
        <Display name="Change" value={<>{sign && result.absolute !== null && sign}{format(result.absolute)}</>}>
          {ratio && <small>{sign}{ratio.slice(0, -1)}.{ratio.slice(-1)}%</small>}</Display>
      </dl>
      <Frame rim={<><Lamps tools={orderedTools([...new Set(sources.map(source => source.tool))])} /><span className="lamps"><span><i className="period-mark" data-before aria-hidden="true" />{monthDay(first)} to {monthDay(shiftDay(first, length - 1))}</span></span></>}>
        <KeyBoard className="stage-board" label={null} make={make} />
      </Frame></>}
  </section>;
}
