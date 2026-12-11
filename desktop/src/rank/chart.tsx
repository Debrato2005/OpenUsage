import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import type { LeaderboardFieldBin, LeaderboardMetric, LeaderboardRow } from '../contracts';
import { brief, nice, score, unitText, whole } from './field';

const ROWS = 16;
const people = (n: bigint) => `${whole(String(n))} ${n === 1n ? 'person' : 'people'}`;

type FieldSelection =
  | { range: { low: string; choose: (low: string) => void }; onPick?: never }
  | { range?: never; onPick: (you: boolean, row: LeaderboardRow | null) => void };
type FieldProps = {
  bins: LeaderboardFieldBin[]; metric: LeaderboardMetric; mark: bigint | null; joined: boolean;
  tint: number | undefined; listed: LeaderboardRow[];
} & FieldSelection;

/** One column for each bin of the field and one square for each person. The bin that holds the own total lights up. */
export function FieldChart({ bins, metric, mark, joined, tint, listed, onPick, range }: FieldProps) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(300), [cursor, setCursor] = useState<number | null>(null), [tip, setTip] = useState<number | null>(null);
  useLayoutEffect(() => { const node = box.current; if (!node) return; const watch = new ResizeObserver(() => setWidth(node.getBoundingClientRect().width)); watch.observe(node); return () => watch.disconnect(); }, []);
  const counts = bins.map(bin => BigInt(bin.count)), max = counts.reduce((m, c) => c > m ? c : m, 1n), per = nice((max + BigInt(ROWS) - 1n) / BigInt(ROWS));
  const own = mark === null ? -1 : bins.findIndex(bin => mark >= BigInt(bin.low) && mark < BigInt(bin.high));
  const rowsOf = (bin: LeaderboardFieldBin) => listed.filter(row => { const v = score(row, metric); return v !== null && v >= BigInt(bin.low) && v < BigInt(bin.high); });
  const pick = (index: number) => {
    const bin = bins[index]!;
    if (range) { range.choose(bin.low); return; }
    const hit = rowsOf(bin);
    if (index === own) onPick(true, null);
    else if (hit.length > 0) onPick(false, hit[0]!);
  };
  const stack = (index: number) => { const n = counts[index]! === 0n ? 0 : Number((counts[index]! + per - 1n) / per); return index === own && !joined ? n + 1 : n; };
  const colWidth = width / bins.length, stride = Math.max(1, Math.ceil(44 / (colWidth * 3)));
  let decade = -1;
  const labels = bins.map(bin => /^10*$/.test(bin.low) && bin.low !== '0' ? ++decade % stride === 0 : false);
  const selected = range ? bins.findIndex(bin => bin.low === range.low) : own;
  const tabbable = cursor ?? Math.max(0, selected);
  const arrows = (event: KeyboardEvent<HTMLDivElement>) => {
    const keys: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, Home: -Infinity, End: Infinity };
    if (!(event.key in keys)) return;
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button')], at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    event.preventDefault();
    const next = Math.max(0, Math.min(buttons.length - 1, at + keys[event.key]!));
    setCursor(next); buttons[next]!.focus();
  };
  const rangeText = (bin: LeaderboardFieldBin) => `${unitText(BigInt(bin.low), metric)}–${unitText(BigInt(bin.high), metric)}`;
  const shown = tip === null ? null : bins[tip]!;
  const rows = range ? Math.max(1, ...bins.map((_, index) => stack(index))) : ROWS;
  return <div className="rank-chart" ref={box} style={{ '--cols': bins.length, '--rows': rows } as CSSProperties}>
    <div className="rank-cols" role="group" aria-label="People by range" onKeyDown={arrows}>
      {bins.map((bin, i) => {
        const n = stack(i), you = i === own, hit = !you && rowsOf(bin).length > 0;
        return <button type="button" key={bin.low} data-field-col={i} data-you={you || undefined} data-hit={hit || undefined}
          aria-pressed={range ? i === selected : undefined} tabIndex={tabbable === i ? 0 : -1}
          aria-label={`${people(counts[i]!)}, ${rangeText(bin)}${you ? ', you' : ''}`}
          onMouseEnter={() => setTip(i)} onMouseLeave={() => setTip(null)} onFocus={() => { setTip(i); setCursor(i); }} onBlur={() => setTip(null)} onClick={() => pick(i)}>
          <span className="rank-stack">{Array.from({ length: n }, (_, k) => <i key={k} data-me={you && k === n - 1 || undefined} data-tint={you && k === n - 1 ? tint : undefined} />)}</span>
          {you && mark !== null && <span className="rank-youtag" data-end={i > bins.length / 2 || undefined} style={{ bottom: `calc(${n} * 10px + 6px)` }}>You <b>{brief(mark, metric)}</b></span>}
        </button>;
      })}
    </div>
    <div className="rank-axis" aria-hidden="true">{bins.map((bin, i) => <span key={bin.low}>{labels[i] ? unitText(BigInt(bin.low), metric) : null}</span>)}</div>
    <p className="rank-legend">{per === 1n ? <>One square, <b>one person</b></> : <>One square, <b>{whole(String(per))} people</b></>}</p>
    {shown && <div className="rank-tip" role="tooltip" data-end={tip! > bins.length / 2 || undefined} style={{ left: `${(tip! + .5) / bins.length * 100}%` }}>{people(BigInt(shown.count))}, {rangeText(shown)}</div>}
  </div>;
}
