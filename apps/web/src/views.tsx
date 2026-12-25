import { useMemo, useState } from 'react';
import { localLogToolNames, localLogToolTints, orderedTools, type LocalLogTool } from '../../../desktop/src/local-tools';
import { KeyBoard, spelled } from '../../../desktop/src/machine/board';
import { Frame, Leds } from '../../../desktop/src/machine/parts';
import { calendar, shiftDay, type Bucket } from '../../../desktop/src/stage/calendar';
import { compactCount, monthDay } from '../../../desktop/src/usage-format';
import { money, whole } from '../../../desktop/src/rank/field';
import { percentText } from '../../../desktop/src/viz';
import { Art } from './art';
import { dayColumns, dayGrid } from './boards';
import { Display, Lamps, Switch } from './parts';
import { Periods } from './periods';
import type { Snapshot } from './snapshot';
import { dateTime } from './time';

type Usage = NonNullable<Snapshot['usage']>;
type Group = Usage['grouped'][number];
type Legacy = Usage['legacy'][number];
type Tool = { key: string; name: string; grouped: Group | null; legacy: Legacy | null };
type Period = 'today' | '7' | '30' | 'all';
type View = 'total' | 'days' | 'Fingerprint' | 'Records' | 'Compare';

const sum = (values: (string | null)[]) => values.length === 0 || values.some(value => value === null) ? null
  : values.reduce((total, value) => total + BigInt(value!), 0n).toString();
const totals = (rows: { tokens: string; micros: string | null }[]) => rows.length
  ? { tokens: sum(rows.map(row => row.tokens))!, micros: sum(rows.map(row => row.micros)) } : null;

/** Every tool and source added together by day. Undated totals and values stay unknown when any part is unknown. */
export function combined(usage: Pick<Usage, 'grouped' | 'legacy'>, zone: string): Omit<Group, 'tool'> {
  const days = new Map<string, { tokens: bigint; micros: bigint | null; retained: boolean; observed: string }>();
  const add = (date: string, tokens: string, micros: string | null, retained: boolean, observed: string) => {
    const day = days.get(date) ?? { tokens: 0n, micros: 0n, retained: false, observed };
    day.tokens += BigInt(tokens);
    day.micros = day.micros === null || micros === null ? null : day.micros + BigInt(micros);
    day.retained ||= retained;
    if (observed > day.observed) day.observed = observed;
    days.set(date, day);
  };
  for (const group of usage.grouped) for (const row of group.dated) add(row.date, row.tokens, row.micros, row.retained, row.observed);
  for (const source of usage.legacy) for (const row of source.days) add(row.date, row.tokens, row.micros, row.retained, source.observed ?? '');
  const dated = [...days.entries()].sort(([a], [b]) => a < b ? -1 : 1)
    .map(([date, day]) => ({ date, retained: day.retained, observed: day.observed, tokens: day.tokens.toString(), micros: day.micros?.toString() ?? null }));
  const observed = [...usage.grouped, ...usage.legacy].map(row => row.observed).filter((v): v is string => v !== null).sort().at(-1) ?? null;
  return { zone, observed, dated, total: totals(dated), unplaced: totals(usage.grouped.flatMap(group => group.unplaced ?? [])) };
}

const dateIn = (zone: string, now: number) => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

/** Keeps the days of one period. "Today" is the date in the zone of each source, not of this browser. */
function during(tools: Tool[], period: Period, today: Map<string, string>): Tool[] {
  if (period === 'all') return tools;
  const keep = (zone: string) => {
    const to = today.get(zone)!, from = shiftDay(to, period === 'today' ? 0 : 1 - Number(period));
    return (row: { date: string }) => row.date >= from && row.date <= to;
  };
  return tools.map(tool => {
    if (tool.legacy) return { ...tool, legacy: { ...tool.legacy, days: tool.legacy.days.filter(keep(tool.legacy.zone)) } };
    const dated = tool.grouped!.dated.filter(keep(tool.grouped!.zone));
    return { ...tool, grouped: { ...tool.grouped!, dated, total: totals(dated), unplaced: null } };
  });
}

const buckets = ({ grouped, legacy }: Tool): Bucket[] => {
  const { tool } = (grouped ?? legacy)!;
  return (grouped?.dated ?? legacy!.days).map(row => ({ startDate: row.date, tool, totalTokens: row.tokens, retained: row.retained }));
};
const ink = (tool: LocalLogTool) => String(localLogToolTints[tool]);

export function Overview({ snapshot, now }: { snapshot: Snapshot; now: number }) {
  const usage = snapshot.usage;
  const tools = useMemo((): Tool[] => usage ? [
    ...usage.grouped.map(row => ({ key: row.tool, name: localLogToolNames[row.tool], grouped: row, legacy: null })),
    ...usage.legacy.map((row, index) => ({ key: row.id, name: `${localLogToolNames[row.tool]} · Source ${index + 1}`, grouped: null, legacy: row })),
  ] : [], [usage]);
  return usage && tools.length ? <Sources usage={usage} tools={tools} zone={snapshot.zone} now={now} />
    : <><header className="page-head"><h1>Overview</h1></header><p className="panel-state">No synced usage sources</p></>;
}

/** `tools` is never empty. */
function Sources({ usage, tools, zone, now }: { usage: Usage; tools: Tool[]; zone: string; now: number }) {
  const [hidden, setHidden] = useState<string[]>([]);
  const [view, setView] = useState<View>('total');
  const [period, setPeriod] = useState<Period>('all');
  const [cut, select] = useState<{ from: string; to: string } | null>(null);
  // Every tool counts by default. A person can leave tools out; one left in shows that tool alone.
  // A new revision can drop the last tool that was shown. The rest then show again.
  const left = tools.filter(tool => !hidden.includes(tool.key)), picked = left.length ? left : tools;
  const toggle = (key: string) => {
    select(null);
    if (!picked.some(tool => tool.key === key)) setHidden(hidden.filter(k => k !== key));
    else if (picked.length > 1) setHidden([...(left.length ? hidden : []), key]);
  };
  const zones = [...new Set(picked.map(tool => (tool.grouped ?? tool.legacy)!.zone))];
  const dates = zones.map(zone => dateIn(zone, now));
  const own = `${picked.map(tool => tool.key).join()} ${dates.join()}`;
  // Compare chooses its own days, so the period of the other views does not cut it.
  const span: Period = view === 'Compare' ? 'all' : period;
  const parts = useMemo(() => during(picked, span, new Map(zones.map((zone, index) => [zone, dates[index]!]))), [tools, own, span]);
  const rows = useMemo(() => parts.flatMap(buckets), [parts]);
  const sources = useMemo(() => parts.map(({ grouped, legacy }) => ({ tool: (grouped ?? legacy)!.tool, rows: grouped?.dated ?? legacy!.days })), [parts]);
  const only = parts.length === 1 ? parts[0]! : null;
  const group = useMemo(() => only?.grouped ?? combined({
    grouped: parts.flatMap(tool => tool.grouped ?? []), legacy: parts.flatMap(tool => tool.legacy ?? []),
  }, only?.legacy?.zone ?? zone), [parts, zone]);
  const last = dates.reduce((a, b) => a > b ? a : b), first = dates.reduce((a, b) => a < b ? a : b);
  const to = span === 'all' ? usage.to : last;
  const from = span === 'all' ? usage.from : shiftDay(first, span === 'today' ? 0 : 1 - Number(span));
  const days = useMemo(() => calendar(from > shiftDay(to, -365) ? from : shiftDay(to, -365), to, rows), [from, to, rows]);
  const shares = useMemo(() => {
    const byTool = new Map<LocalLogTool, bigint>();
    for (const row of rows) byTool.set(row.tool, (byTool.get(row.tool) ?? 0n) + BigInt(row.totalTokens));
    return orderedTools([...byTool.keys()]).map(tool => ({ tool, tokens: byTool.get(tool)! }));
  }, [rows]);
  const total = group.total === null ? null : BigInt(group.total.tokens);
  const board = useMemo(() => {
    if (view === 'days') {
      const list = days.map(day => ({ parts: day.total === null ? null : orderedTools([...day.tools.keys()]).map(tool => ({ ink: ink(tool), amount: day.tools.get(tool)! })), faded: day.retained }));
      return list.length > 62 ? dayGrid(list, days[0]!.date) : dayColumns(list);
    }
    const all = shares.reduce((all, row) => all + row.tokens, 0n);
    const at = (share: number) => {
      let left = BigInt(Math.floor(share * 10_000)) * all;
      for (const { tool, tokens } of shares) { left -= tokens * 10_000n; if (left < 0n) return ink(tool); }
      return shares.length ? ink(shares.at(-1)!.tool) : 'other';
    };
    return (w: number, h: number) => spelled(total === null ? '--' : compactCount(total), at, w, h, total === null ? .4 : 1);
  }, [view, days, shares, total]);

  const name = only?.name ?? (picked.length === tools.length ? 'All tools' : picked.map(tool => tool.name).join(' + '));
  const history = only?.legacy?.days ?? group.dated;
  const listed = cut ? history.filter(row => row.date >= cut.from && row.date <= cut.to) : history;
  const active = new Set(history.filter(row => row.tokens !== '0').map(row => row.date)).size;
  const range = from === to ? monthDay(to) : `${monthDay(from)} to ${monthDay(to)}`;
  const legend = <Lamps tools={shares.map(row => row.tool)} />;
  const empty = !rows.length;
  return <>
    <header className="page-head">
      <h1>Overview</h1>
      {view !== 'Compare' && <Switch label="Period" value={period} change={next => { select(null); setPeriod(next); }}
        options={[['today', 'Today'], ['7', '7 days'], ['30', '30 days'], ['all', 'All']]} />}
      <Switch label="Usage view" className="views" value={view} change={next => { select(null); setView(next); }}
        options={[['total', 'Total'], ['days', 'Days'], ['Fingerprint', 'Fingerprint'], ['Records', 'Records'], ['Compare', 'Compare']]} />
    </header>
    {tools.length > 1 && <div className="tool-keys" role="group" aria-label="Tools">
      {tools.map(tool => <button key={tool.key} type="button" className="key" aria-pressed={picked.includes(tool)} onClick={() => toggle(tool.key)}
        data-tint={localLogToolTints[(tool.grouped ?? tool.legacy)!.tool]}><i className="lamp" aria-hidden="true" />{tool.name}</button>)}
    </div>}
    {view !== 'Compare' && <dl className="displays plate">
      <Display name="Tokens" value={total === null ? 'Not available' : whole(String(total))} />
      <Display name="Estimated value" value={money(group.total?.micros ?? null)} />
      <Display name="Active days" value={empty ? 'Not available' : active} />
      {group.unplaced && <Display name="Undated tokens" value={whole(group.unplaced.tokens)} />}
      {group.unplaced && <Display name="Undated estimated value" value={money(group.unplaced.micros)} />}
    </dl>}
    <div className="stage" data-wide={view === 'Compare' || undefined}>
      <section aria-label={view === 'total' ? 'Token total' : 'Token history'}>
        <h2 className={view === 'Compare' ? 'sr-only' : 'stage-name'}>{name}</h2>
        {view === 'Compare' ? <Periods key={own + usage.to} rows={history} from={usage.from} to={usage.to} zone={only?.legacy?.zone ?? group.zone}
          sources={sources} />
          : !cut && !empty && (view === 'Fingerprint' || view === 'Records') ? <Art key={own + from + view} mode={view} from={days[0]!.date} to={to} rows={rows} open={(from, to) => select({ from, to })} />
          : <>
            {cut ? <button type="button" className="key" onClick={() => select(null)}>Back to {view}</button>
              : <Frame rim={<>{legend}<span>{view === 'total' && total !== null ? <><strong>{whole(String(total))}</strong> tokens</> : range}</span></>}>
                <KeyBoard className="stage-board" label={null} make={board} />
              </Frame>}
            {empty ? <p className="muted">No saved usage in this period</p> : (cut || view === 'days') && <ul className="reading-list plate rack">
              {listed.slice().reverse().map((row, index) =>
                <li key={index}><span>{row.date}{'model' in row && row.model && <small>{row.model}</small>}
                  {row.retained && <small>Retained</small>}</span><strong>{whole(row.tokens)} <small>tokens</small></strong></li>)}
            </ul>}
          </>}
      </section>
      {view !== 'Compare' && <div className="stage-side">
        {shares.length > 1 && total !== null && total > 0n && <section className="plate rack" aria-label="Share by tool">
          <h2>Share by tool</h2>
          <ul className="shares">{[...shares].sort((a, b) => a.tokens < b.tokens ? 1 : -1).map(({ tool, tokens }) => <li key={tool} data-tint={localLogToolTints[tool]}>
            <span>{localLogToolNames[tool]}</span><span>{compactCount(tokens)} <b>{percentText(tokens, total)}</b></span>
            <Leds share={Number(tokens * 1000n / total) / 1000} /></li>)}</ul>
        </section>}
        <section className="plate rack">
          <h2>Source details</h2>
          <dl className="details-list">
            <div><dt>Scope</dt><dd>{!only ? `${picked.length} sources combined` : only.grouped ? 'Grouped local logs' : 'Legacy local logs'}</dd></div>
            <div><dt>Time zone</dt><dd>{group.zone}</dd></div>
            <div><dt>Observed</dt><dd>{dateTime(group.observed, group.zone)}</dd></div>
            <div><dt>Synced days</dt><dd>{usage.from} to {usage.to}</dd></div>
          </dl>
        </section>
      </div>}
    </div>
  </>;
}
