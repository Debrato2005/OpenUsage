"""Compares pace periods on synthetic usage traces (SC-058). Run: python3 tests/tools/pace_period.py

Each trace is one quota window of synthetic use, read every 5 minutes and shown as a whole
percent. No real usage data. The seed is fixed, so each run prints the same table. Columns:
shown   readings that give a rate, of all readings
idle    shown readings with a rate of zero
false   shown readings with a rate of zero while real use runs above a quarter of even pace
wrong   forecasts that pass 100% when the window does not, or the reverse
flip    forecasts that whole-percent rounding moves across 100%
error   median distance between the forecast and the final use, in percentage points
"""
import bisect
import math
import random
import statistics

STEP = 5
TOTALS = [40, 70, 95, 130, 200]


def demand(kind, rng, minutes, start):
    """Relative use for each 5 minutes. `start` is the minute of the week, from Monday 00:00."""
    out, on, left = [], False, 0
    for k in range(minutes // STEP):
        t = start + k * STEP
        day, hour = (t // 1440) % 7, (t % 1440) / 60
        if kind == 'steady':
            out.append(1.0)
            continue
        if left <= 0:
            on = not on
            left = rng.choice([15, 25, 40, 60] if on else [10, 20, 30, 50])
        left -= STEP
        active = {'office': day < 5 and (9 <= hour < 12.5 or 13.5 <= hour < 18),
                  'evening': 19 <= hour < 23.5 or (day >= 5 and 11 <= hour < 17),
                  'session': True}[kind]
        out.append(rng.uniform(.4, 1.6) if active and on else 0.0)
    return out


def powered(mode, t):
    hour = (t % 1440) / 60
    return {'always': True, 'night off': 7 <= hour < 23.5, 'laptop': 8.75 <= hour < 18.5}[mode]


def study(window, period, gap, halves, kinds, mode, runs=6, seed=1):
    rng = random.Random(seed)
    readings = shown = idle = false_idle = wrong = flip = forecasts = 0
    errors = []
    for kind in kinds:
        for total in TOTALS:
            for _ in range(runs):
                start = rng.randrange(0, 10080, STEP)
                use = demand(kind, rng, window, start)
                if not sum(use):
                    continue
                true, scale = [0.0], total / sum(use)
                for x in use:
                    true.append(true[-1] + x * scale)
                seen = [(k * STEP, math.floor(min(true[k], 100))) for k in range(len(true) - 1) if powered(mode, start + k * STEP)]
                times = [t for t, _ in seen]
                for i in range(0, len(seen), max(1, len(seen) // 60)):
                    t, used = seen[i]
                    if used >= 100:
                        break
                    readings += 1
                    j = bisect.bisect_right(times, t - period) - 1
                    if j < 0 or t - period - times[j] >= gap or any(times[q + 1] - times[q] >= gap for q in range(j, i)):
                        continue
                    if halves:
                        q = bisect.bisect_right(times, t - period // 2) - 1
                        # Readings rarely fall on the middle, so the halves compare as rates.
                        a, b = (seen[q][1] - seen[j][1]) * (t - times[q]), (used - seen[q][1]) * (times[q] - times[j])
                        if (a or b) and (a <= 0 or b <= 0 or a > 2 * b or b > 2 * a):
                            continue
                    shown += 1
                    span, points = t - times[j], used - seen[j][1]
                    real = true[t // STEP] - true[times[j] // STEP]
                    if points == 0:
                        idle += 1
                        false_idle += real * window / span > 25
                        continue
                    forecasts += 1
                    forecast = used + points * (window - t) / span
                    errors.append(abs(forecast - true[-1]))
                    wrong += (forecast > 100) != (true[-1] > 100)
                    flip += (forecast > 100) != (true[t // STEP] + real * (window - t) / span > 100)
    share = lambda part, whole: 100 * part / max(1, whole)
    return (share(shown, readings), share(idle, shown), share(false_idle, shown), share(wrong, forecasts),
            share(flip, forecasts), statistics.median(errors) if errors else math.nan)


def table(name, window, cases, kinds, mode='always'):
    print(f'\n{name}, {mode}\nperiod h  gap h  halves | shown  idle false wrong  flip error')
    for period, gap, halves in cases:
        row = ' '.join(f'{x:5.1f}' for x in study(window, period, gap, halves, kinds, mode))
        print(f'{period / 60:8.1f} {gap / 60:6.1f} {"yes" if halves else "no":>7} | {row}')


if __name__ == '__main__':
    table('5 hours', 300, [(p, 10, True) for p in (15, 30, 45, 60, 90)], ['steady', 'session'])
    table('24 hours', 1440, [(p, p // 3, True) for p in (30, 60, 144, 288, 480)], ['steady', 'session', 'office'])
    week = ['steady', 'office', 'evening']
    # No supported tool has a window between one day and a week. These choose where whole days start.
    for days in (3, 5, 6):
        tenth = days * 144
        table(f'{days} days', days * 1440, [(tenth, tenth // 3, True), (tenth, 2 * tenth // 3, False), (1440, 960, False)], week)
    # One tenth of 15 days is halfway between one and two days.
    table('15 days', 21600, [(p, 2 * p // 3, False) for p in (1440, 2880)], week)
    table('Week', 10080, [(30, 10, True)] + [(p, max(10, 2 * p // 3), False) for p in (30, 120, 360, 1008, 1440, 2880)], week)
    table('Week', 10080, [(1440, g, False) for g in (10, 480, 720, 960)], week, 'night off')
    for mode in ('always', 'laptop'):
        table('Week, office hours only', 10080, [(1440, g, h) for g in (10, 480, 720, 960) for h in (True, False)], ['office'], mode)
    table('30 days', 43200, [(p, max(10, 2 * p // 3), False) for p in (30, 1440, 4320)], week)
