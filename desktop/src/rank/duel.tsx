import { useState } from 'react';
import type { LeaderboardMetric } from '../contracts';
import { compactCount, dollars } from '../usage-format';
import './duel.css';

type Player = { login: string; personal?: boolean; tokens: bigint | null; value: bigint | null };

// Both totals come from one snapshot. Switching units never requests a new board.
export function Duel({ first, second, initial }: { first: Player; second: Player; initial: LeaderboardMetric }) {
  const [metric, setMetric] = useState(initial);
  const a = first[metric], b = second[metric];
  const total = a === null || b === null ? null : a + b;
  const share = total !== null && total > 0n && a !== null ? Number(a * 10000n / total) / 100 : null;
  const leader = a !== null && b !== null && a > b ? first : second;
  const gap = a === null || b === null ? null : a > b ? a - b : b - a;
  const format = (n: bigint) => metric === 'tokens' ? compactCount(n) : n > 0n && n < 5000n ? '<$0.01' : dollars(n);
  return <section className="duel" aria-label="Head to head">
    <div role="group" aria-label="Compare by">
      <button type="button" aria-pressed={metric === 'tokens'} onClick={() => setMetric('tokens')}>Tokens</button>
      <button type="button" aria-pressed={metric === 'value'} onClick={() => setMetric('value')}>Estimated value</button>
    </div>
    <div aria-live="polite" aria-atomic="true">
      <div className="duel-scores">
        {[first, second].map(({ login, [metric]: n }, i) => <div key={i}>
          <bdi>{login}</bdi><strong>{n === null ? 'Not available' : format(n)}</strong>
        </div>)}
      </div>
      {share !== null && <div className="duel-field" aria-hidden="true">
        {[0, 1, 2, 3, 4].map(row => <div key={row}><i style={{ width: `${share}%` }} /></div>)}
      </div>}
      {gap !== null && <p>{gap === 0n ? 'Tied' : <>
        <bdi>{leader.login}</bdi> {leader.personal ? 'lead' : 'leads'} by {format(gap)}
        {metric === 'tokens' && (gap === 1n ? ' token' : ' tokens')}
      </>}</p>}
    </div>
  </section>;
}
