import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import type { LeaderboardFieldBin, LeaderboardMetric, LeaderboardRow } from '../contracts';
import { displayScore, includesScore, nice, scaleText, score, unitText, whole } from './field';

const ROWS = 16;
const people = (n: bigint) => `${whole(String(n))} ${n === 1n ? 'person' : 'people'}`;

type FieldSelection =
  | { range: { low: string; choose: (low: string) => void }; onPick?: never }
  | { range?: never; onPick: (you: boolean, row: LeaderboardRow | null) => void };
type FieldProps = {
  bins: LeaderboardFieldBin[]; metric: LeaderboardMetric; mark: bigint | null; joined: boolean;
  tint: number | undefined; listed: LeaderboardRow[];
} & FieldSelection;

/** The desktop list and the Field inspect the same interval. Web supplies its own range selector. */
export function FieldChart({ bins, metric, mark, joined, tint, listed, onPick, range, inspect, highlight }: FieldProps & {
  inspect?: (bin: LeaderboardFieldBin | null) => void; highlight?: bigint | null;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(300), [cursor, setCursor] = useState<number | null>(null), [tip, setTip] = useState<number | null>(null);
  useLayoutEffect(() => { const node = box.current; if (!node) return; const watch = new ResizeObserver(() => setWidth(node.getBoundingClientRect().width)); watch.observe(node); return () => watch.disconnect(); }, []);
  const counts = bins.map(bin => BigInt(bin.count)), max = counts.reduce((m, c) => c > m ? c : m, 1n), per = nice((max + BigInt(ROWS) - 1n) / BigInt(ROWS));
  const own = bins.findIndex(bin => includesScore(bin, mark));
  // Matching does not change as the pointer sweeps over the Field.
  const hits = useMemo(() => bins.map(bin => listed.find(row => includesScore(bin, score(row, metric)))), [bins, listed, metric]);
  const look = (i: number | null) => { setTip(i); inspect?.(i === null ? null : bins[i]!); };
  const pick = (index: number) => {
    const bin = bins[index]!;
    if (range) { range.choose(bin.low); return; }
    const hit = hits[index];
    if (index === own) onPick(true, null);
    else if (hit) onPick(false, hit);
  };
  const stack = (index: number) => { const n = counts[index]! === 0n ? 0 : Number((counts[index]! + per - 1n) / per); return index === own && !joined ? n + 1 : n; };
  const colWidth = width / bins.length, labelWidth = !range && metric === 'value' ? 78 : 44;
  const stride = Math.max(1, Math.ceil(labelWidth / (colWidth * 3)));
  let decade = -1;
  const labels = bins.map(bin => (!range && bins.length <= 6 && colWidth >= labelWidth)
    || (/^10*$/.test(bin.low) && ++decade % stride === 0));
  if (!range && !labels.includes(true)) labels[0] = true;
  const selected = range ? bins.findIndex(bin => bin.low === range.low) : own;
  const tabbable = cursor !== null && cursor < bins.length ? cursor : Math.max(0, selected);
  const arrows = (event: KeyboardEvent<HTMLDivElement>) => {
    const keys: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, Home: -Infinity, End: Infinity };
    if (!(event.key in keys)) return;
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button')], at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    event.preventDefault();
    const next = Math.max(0, Math.min(buttons.length - 1, at + keys[event.key]!));
    setCursor(next); buttons[next]!.focus();
  };
  const edge = (value: string) => range ? unitText(BigInt(value), metric) : scaleText(BigInt(value), metric);
  const rangeText = (bin: LeaderboardFieldBin) => `${edge(bin.low)}–${edge(bin.high)}`;
  const active = tip ?? bins.findIndex(bin => includesScore(bin, highlight ?? null));
  const shown = bins[active];
  const rows = Math.max(1, ...bins.map((_, index) => stack(index)));
  return <div className="rank-chart" ref={box} style={{ '--cols': bins.length, '--rows': rows } as CSSProperties}>
    <div className="rank-cols" role="group" aria-label="People by range" onKeyDown={arrows}>
      {bins.map((bin, i) => {
        const n = stack(i), you = i === own, hit = !you && hits[i] !== undefined;
        return <button type="button" key={bin.low} data-field-col={i} data-you={you || undefined} data-hit={hit || undefined}
          data-inspected={!range && i === active || undefined} style={range ? undefined : { '--column': i, '--n': n } as CSSProperties}
          aria-disabled={!range && !hit && !you || undefined}
          aria-pressed={range ? i === selected : undefined} tabIndex={tabbable === i ? 0 : -1}
          aria-label={range ? `${people(counts[i]!)}, ${rangeText(bin)}` :
            `${people(counts[i]!)}, ${edge(bin.low)} to under ${edge(bin.high)}${metric === 'tokens' ? ' tokens' : ''}${you ? ', show your row' : hit ? ', show on Board' : ', no listed people'}`}
          onMouseEnter={() => look(i)} onMouseLeave={() => look(null)} onFocus={() => { look(i); setCursor(i); }} onBlur={() => look(null)} onClick={() => pick(i)}>
          <span className="rank-stack">{Array.from({ length: n }, (_, k) => <i key={k} data-me={you && k === n - 1 || undefined} data-tint={you && k === n - 1 ? tint : undefined} />)}</span>
          {you && mark !== null && <span className="rank-youtag" data-end={i >= bins.length / 2 || undefined} style={range ? { bottom: `calc(${n} * 10px + 6px)` } : undefined}>You <b>{displayScore(mark, metric)}</b></span>}
        </button>;
      })}
    </div>
    <div className="rank-axis" aria-hidden="true">{bins.map((bin, i) => <span key={bin.low}>{labels[i] ? edge(bin.low) : null}</span>)}</div>
    <p className="rank-legend">{per === 1n ? <>One square, <b>one person</b></> : <>One square, <b>{!range && 'up to '}{whole(String(per))} people</b></>}</p>
    {range ? shown && <div className="rank-tip" role="tooltip" data-end={active > bins.length / 2 || undefined} style={{ left: `${(active + .5) / bins.length * 100}%` }}>{people(BigInt(shown.count))}, {rangeText(shown)}</div>
      : <div className="rank-probe" role={shown ? 'tooltip' : undefined}>
        {shown ? <><b>{people(BigInt(shown.count))}</b> · {edge(shown.low)} to &lt;{edge(shown.high)}{metric === 'tokens' && ' tokens'} · {active === own ? 'Show your row' : hits[active] ? 'Show on Board' : 'No listed people'}</>
          : metric === 'tokens' ? 'Token totals' : 'Estimated value at public API prices'}
      </div>}
  </div>;
}
