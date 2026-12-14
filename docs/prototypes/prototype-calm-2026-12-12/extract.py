#!/usr/bin/env python3
"""Aggregate local Claude Code and Codex usage logs into data.js for the prototype.

Reads only timestamps, token counts, model names, working-directory names and
Codex rate-limit fields. Never reads message text. Never reads credentials.
Checked-in data.js under docs/prototypes/ is synthetic; local extraction stays local (.tools is git-ignored).
"""
import glob, json, os, subprocess, sys, time
from collections import defaultdict
from datetime import datetime, timedelta, date

HOME = os.path.expanduser('~')
NOW = datetime.now()
DAY0 = date.today() - timedelta(days=364)
DAYS = 365
hourly = [[0] * (DAYS * 24), [0] * (DAYS * 24)]
cache = [[0] * DAYS, [0] * DAYS]
models = defaultdict(lambda: {'tool': 0, 'days': defaultdict(int)})
projects = defaultdict(lambda: defaultdict(int))
samples = []


def hidx(ts):
    """ISO string or epoch -> fractional hours since local DAY0 midnight, or None."""
    if isinstance(ts, (int, float)):
        dt = datetime.fromtimestamp(ts)
    else:
        dt = datetime.fromtimestamp(datetime.fromisoformat(ts.replace('Z', '+00:00')).timestamp())
    h = (dt.date() - DAY0).days * 24 + dt.hour + dt.minute / 60 + dt.second / 3600
    return h


def add(tool, ts, tokens, cached, model, cwd):
    h = hidx(ts)
    if h is None or h < 0 or h >= DAYS * 24 or tokens <= 0:
        return
    hourly[tool][int(h)] += tokens
    cache[tool][int(h // 24)] += cached
    if model:
        models[model]['tool'] = tool
        models[model]['days'][int(h // 24)] += tokens
    if cwd:
        projects[os.path.basename(cwd.rstrip('/')) or cwd][int(h // 24)] += tokens


def lines(path):
    if path.endswith('.zst'):
        out = subprocess.run(['zstd', '-dcq', path], capture_output=True).stdout
        return out.decode('utf-8', 'replace').splitlines()
    with open(path, encoding='utf-8', errors='replace') as f:
        return f.readlines()


# Claude Code: one usage record per assistant message, deduplicated by message and request id
seen = set()
for path in glob.glob(f'{HOME}/.claude/projects/**/*.jsonl', recursive=True):
    for ln in lines(path):
        if '"usage"' not in ln or '"assistant"' not in ln:
            continue
        try:
            o = json.loads(ln)
        except ValueError:
            continue
        m = o.get('message') or {}
        u = m.get('usage')
        if o.get('type') != 'assistant' or not u or m.get('model') in (None, '<synthetic>'):
            continue
        key = (m.get('id'), o.get('requestId'))
        if key in seen:
            continue
        seen.add(key)
        cr = u.get('cache_read_input_tokens') or 0
        tok = (u.get('input_tokens') or 0) + (u.get('output_tokens') or 0) + (u.get('cache_creation_input_tokens') or 0) + cr
        add(0, o.get('timestamp'), tok, cr, m.get('model'), o.get('cwd'))

# Codex: cumulative totals per session file, deduplicated across resumed copies
seen = set()
for path in glob.glob(f'{HOME}/.codex/sessions/**/*.jsonl*', recursive=True):
    prev, prevc, model, cwd = 0, 0, None, None
    for ln in lines(path):
        if '"token_count"' not in ln and '"turn_context"' not in ln and '"session_meta"' not in ln:
            continue
        try:
            o = json.loads(ln)
        except ValueError:
            continue
        p = o.get('payload') or {}
        if o.get('type') in ('turn_context', 'session_meta'):
            model = p.get('model') or model
            cwd = p.get('cwd') or cwd
            continue
        if p.get('type') != 'token_count':
            continue
        info, rl, ts = p.get('info') or {}, p.get('rate_limits') or {}, o.get('timestamp')
        tot = (info.get('total_token_usage') or {})
        t, c = tot.get('total_tokens') or 0, tot.get('cached_input_tokens') or 0
        key = (ts, t)
        if key in seen:
            prev, prevc = max(prev, t), max(prevc, c)
            continue
        seen.add(key)
        d, dc = t - prev, c - prevc
        if d < 0:
            last = info.get('last_token_usage') or {}
            d, dc = last.get('total_tokens') or 0, last.get('cached_input_tokens') or 0
        prev, prevc = t, c
        if d > 0:
            add(1, ts, d, max(0, dc), model, cwd)
        if ts and (rl.get('primary') or rl.get('secondary')):
            h = hidx(ts)
            if 0 <= h < DAYS * 24 + 24:
                win = {}
                for w in (rl.get('primary') or {}, rl.get('secondary') or {}):
                    m = w.get('window_minutes')
                    if m and w.get('resets_at') and w.get('used_percent') is not None:
                        win['h5' if m <= 300 else 'wk' if m <= 10080 else 'mo'] = (w['used_percent'], round(hidx(w['resets_at']), 4), m / 60)
                if 'wk' in win or 'mo' in win:
                    samples.append((round(h, 4), rl.get('plan_type') or 'unknown', win, max(0, d)))

samples.sort(key=lambda x: x[0])
# group samples into long windows (weekly, or monthly when no weekly), then chain windows into accounts
wins = {}
for t, plan, win, tok in samples:
    kind = 'wk' if 'wk' in win else 'mo'
    used, reset, length = win[kind]
    key = None
    for k in ((plan, kind, round(reset, 1)), (plan, kind, round(reset, 1) - .1), (plan, kind, round(reset, 1) + .1)):
        if k in wins and abs(wins[k]['reset'] - reset) < .08:
            key = k; break
    if key is None:
        key = (plan, kind, round(reset, 1)); wins[key] = {'plan': plan, 'kind': kind, 'reset': reset, 'len': length, 'first': t, 'pts': [], 'h5': {}, 'tok': defaultdict(int)}
    w = wins[key]
    w['pts'].append((t, used)); w['tok'][int(t // 24)] += tok
    if 'h5' in win:
        u5, r5, _ = win['h5']; w['h5'].setdefault(round(r5, 2), []).append((t, u5))
chains = []
for w in sorted(wins.values(), key=lambda w: w['first']):
    start = max(w['reset'] - w['len'], w['first'] - 1e-6) if w['first'] >= w['reset'] - w['len'] else w['first']
    fit = [c for c in chains if c['plan'] == w['plan'] and c['kind'] == w['kind'] and c['wins'][-1]['reset'] <= w['first'] + .05]
    if fit:
        max(fit, key=lambda c: c['wins'][-1]['reset'])['wins'].append(w)
    else:
        chains.append({'plan': w['plan'], 'kind': w['kind'], 'wins': [w]})


def squeeze(pts):
    """Keep the first and last reading of each run of equal values."""
    out = []
    for i, (t, u) in enumerate(pts):
        if not out or u != out[-1][1] or i == len(pts) - 1 or pts[i + 1][1] != u:
            out.append([round(t, 3), u])
    return out


accounts = []
for c in chains:
    tok = defaultdict(int)
    for w in c['wins']:
        for k, v in w['tok'].items(): tok[k] += v
    accounts.append({'plan': c['plan'], 'kind': c['kind'], 'len': c['wins'][0]['len'],
                     'wins': [{'reset': round(w['reset'], 3), 'pts': squeeze(w['pts']), 'h5': [[r, squeeze(p)] for r, p in sorted(w['h5'].items())]} for w in c['wins']],
                     'tok': dict(tok)})
accounts.sort(key=lambda a: -a['wins'][-1]['pts'][-1][0])
data = {
    'generated': NOW.isoformat(timespec='seconds'),
    'day0': DAY0.isoformat(),
    'now': round(hidx(time.time()), 4),
    'hourly': hourly,
    'cache': cache,
    'models': {k: {'tool': v['tool'], 'days': dict(v['days'])} for k, v in models.items()},
    'projects': {k: dict(v) for k, v in projects.items()},
    'codex': accounts,
}
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'data.js')
with open(out, 'w') as f:
    f.write('window.OU_DATA = ' + json.dumps(data, separators=(',', ':')) + ';\n')
print(f"claude {sum(hourly[0]):,} codex {sum(hourly[1]):,} models {len(models)} projects {len(projects)} samples {len(samples)} accounts {len(accounts)} -> {out}", file=sys.stderr)
