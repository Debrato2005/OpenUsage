import type { LocalUsageView } from '../contracts';
import { useOpenDetail } from '../detail-panel';
import { localLogToolNames, localLogToolTints } from '../local-tools';
import { compactCount } from '../overview-charts';
import { TipRow, TipTitle, percentText, useTooltip } from '../viz';
import { apportion } from './unit-matrix';
import './dot-number.css';

const exact = new Intl.NumberFormat('en-US');

// A 5 by 7 pixel font. Each row is a string, and # is a lit pixel.
const glyphs: Record<string, string[]> = {
  '0': ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
  '1': ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  '2': ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  '3': ['####.', '....#', '....#', '.###.', '....#', '....#', '####.'],
  '4': ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  '6': ['..##.', '.#...', '#....', '####.', '#...#', '#...#', '.###.'],
  '7': ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
  '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  '9': ['.###.', '#...#', '#...#', '.####', '....#', '...#.', '.##..'],
  '.': ['..', '..', '..', '..', '..', '##', '##'],
  'K': ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  'M': ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  'B': ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  'T': ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
};

type Pixel = { x: number; y: number; on: boolean };
// Lays the text out in pixel columns with one blank column between glyphs.
function pixels(text: string) {
  const out: Pixel[] = [];
  let x = 0;
  for (const char of text) {
    const glyph = glyphs[char];
    if (!glyph) continue;
    if (x > 0) x++;
    glyph.forEach((row, y) => [...row].forEach((cell, dx) => out.push({ x: x + dx, y, on: cell === '#' })));
    x += glyph[0]!.length;
  }
  return { out, columns: x };
}

const CELL = 20;

/** The hero number drawn as a dot matrix. Columns take the tool tints in proportion to each tool's share. */
export function DotNumber({ value, view, label }: { value: bigint | null; view: LocalUsageView | null; label: string }) {
  const tip = useTooltip();
  const open = useOpenDetail();
  if (value === null) return <div className="dot-number" data-dot-number><p className="dot-number-missing"><bdi>Not available</bdi></p><p className="dot-number-label">{label}</p></div>;
  const text = compactCount(value);
  const { out, columns } = pixels(text);
  const tools = view?.tools ?? [];
  const totals = tools.map(t => BigInt(t.totalTokens));
  const toolTotal = totals.reduce((sum, t) => sum + t, 0n);
  // Column c takes the tint of the tool whose share covers it, left to right in view order.
  const spans = apportion(totals, columns);
  const tintAt: (number | undefined)[] = [];
  spans.forEach((span, i) => { for (let k = 0; k < span; k++) tintAt.push(localLogToolTints[tools[i]!.tool]); });
  const rows = <>{tools.map(t => <TipRow key={t.tool} tint={localLogToolTints[t.tool]} name={localLogToolNames[t.tool]} value={<>{exact.format(BigInt(t.totalTokens))} · {percentText(BigInt(t.totalTokens), toolTotal)}</>} />)}
    <TipRow strong name="Total" value={exact.format(value)} /></>;
  const details = () => open({ label: 'Tokens details', title: 'Tokens', content: <dl className="detail-rows">
    <dt>Exact value</dt><dd>{exact.format(value)}</dd>
    {tools.map(t => <span className="detail-row-pair" key={t.tool}><dt>{localLogToolNames[t.tool]}</dt><dd>{exact.format(BigInt(t.totalTokens))}, {percentText(BigInt(t.totalTokens), toolTotal)}</dd></span>)}
    {view && <><dt>Dates</dt><dd>{view.startDate} to {view.endDate}, days in {view.timeZone}</dd>
      <dt>Source</dt><dd>Local logs on this device, read by ccusage {view.scannerVersions.join(', ') || 'Not available'}</dd></>}
  </dl> });
  return <div className="dot-number" data-dot-number data-exact-value={String(value)}>
    <button type="button" className="dot-number-button" aria-haspopup="dialog" onClick={details}
      onMouseMove={event => tip.show(<><TipTitle>{text} tokens</TipTitle>{rows}</>, { x: event.clientX, y: event.clientY })} onMouseLeave={() => tip.hide()}
      onFocus={event => tip.show(<><TipTitle>{text} tokens</TipTitle>{rows}</>, event.currentTarget.getBoundingClientRect())} onBlur={() => tip.hide()}>
      <svg className="dot-number-svg" role="img" aria-label={`${exact.format(value)} tokens`} viewBox={`0 0 ${columns * CELL} ${7 * CELL}`} style={{ maxWidth: columns * CELL }}>
        {/* A new value remounts the pixels, so they fade in again. */}
        <g key={text}>{out.map(pixel => <rect key={`${pixel.x}:${pixel.y}`} x={pixel.x * CELL + 2} y={pixel.y * CELL + 2} width={CELL - 4} height={CELL - 4} rx={3}
          className={pixel.on ? 'dot-number-on' : 'dot-number-off'} data-tint={pixel.on ? tintAt[pixel.x] : undefined}
          style={pixel.on ? { animationDelay: `${pixel.x * 18 + pixel.y * 6}ms` } : undefined} />)}</g>
      </svg>
    </button>
    <p className="dot-number-label">{label}</p>
  </div>;
}

/** Any short number as dots. The columns take the tints in proportion to their weights. */
export function DotText({ text, shares }: { text: string; shares: { tint: number; weight: bigint }[] }) {
  const { out, columns } = pixels(text);
  const tints: (number | undefined)[] = [];
  apportion(shares.map(s => s.weight), columns).forEach((count, i) => { for (let k = 0; k < count; k++) tints.push(shares[i]!.tint); });
  return <svg className="dot-number-svg" viewBox={`0 0 ${columns * CELL} ${7 * CELL}`} preserveAspectRatio="xMinYMid meet" aria-hidden="true">{out.map(pixel => <rect key={`${pixel.x}:${pixel.y}`} x={pixel.x * CELL + 2} y={pixel.y * CELL + 2} width={CELL - 4} height={CELL - 4} rx={4} className={pixel.on ? 'dot-number-lit' : 'dot-number-off'} data-tint={pixel.on ? tints[pixel.x] : undefined} />)}</svg>;
}
