"""OU-LOG-007/009/012, AT-65. Run directly with OPENUSAGE_NATIVE_CCUSAGE set."""
import json
import os
from pathlib import Path
import tempfile
import unittest

from test_ccusage_codex_candidate import digest, run_report

ROOT = Path(__file__).resolve().parents[2]
FIELDS = ('inputTokens', 'outputTokens', 'cacheCreationTokens', 'cacheReadTokens', 'totalTokens')
SINGLE = (1000, 500, 200, 3000, 4700)
PAIR = (2011, 1000, 400, 6000, 9411)


def record(index, inputs, key='"usage":', *, decoy=False):
    row = {
        'timestamp': f'2026-11-04T09:00:0{index}Z', 'sessionId': 'synthetic',
        'type': 'assistant', 'requestId': f'req_{index}',
        'message': {'role': 'assistant', 'id': f'msg_{index}',
                    'model': 'claude-sonnet-4-5-20250929',
                    'usage': {'input_tokens': inputs, 'output_tokens': 500,
                              'cache_creation_input_tokens': 200, 'cache_read_input_tokens': 3000}},
    }
    if decoy:
        row['metadata'] = {'usage': {'input_tokens': 999999}}
    line = json.dumps(row, separators=(',', ':')).replace('"usage":', key, 1)
    if json.loads(line) != row:
        raise ValueError('Usage formatting changed the source record')
    return line + '\n'


def cases():
    compact = record(1, 1000)
    yield 'compact', compact, SINGLE
    yield 'compact-pair', compact + record(2, 1011), PAIR
    for name, key in [('before', '"usage" :'), ('after', '"usage": '),
                      ('tabs', '"usage"\t:\t'), ('escaped', r'"\u0075sage":')]:
        yield name, record(1, 1000, key), SINGLE
    for name, key in [('spaced', '"usage" : '), ('escaped', r'"\u0075sage":')]:
        other = record(2, 1011, key)
        yield name + '-last', compact + other, PAIR
        yield name + '-first', other + compact, PAIR
        yield name + '-decoy', record(1, 1000, key, decoy=True), SINGLE


class ClaudeReleaseTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.binary = Path(os.environ['OPENUSAGE_NATIVE_CCUSAGE']).resolve(strict=True)
        pin = json.loads((ROOT / 'packaging/ccusage-build.json').read_text())
        if digest(cls.binary) != pin['executables']['x86_64-unknown-linux-gnu']['sha256']:
            raise ValueError('Expected the Linux x86_64 release scanner')

    def test_daily_and_session_counts(self):
        for name, lines, expected in cases():
            for kind, command in [('daily', ['daily', '--by-agent']), ('sessions', ['claude', 'session'])]:
                with tempfile.TemporaryDirectory() as directory:
                    root = Path(directory)
                    path = root / 'projects/synthetic/synthetic.jsonl'
                    path.parent.mkdir(parents=True)
                    path.write_text(lines)
                    for scan in (1, 2):
                        with self.subTest(case=name, report=kind, scan=scan):
                            result = run_report(self.binary, root, kind, variable='CLAUDE_CONFIG_DIR',
                                                command=command)
                            self.assertEqual(result['exitCode'], 0, result['stderr'])
                            measured = result['measurement']
                            self.assertEqual(measured['totalTokens'], expected[-1])
                            self.assertEqual(measured['invariantErrors'], [])
                            report = result['report']
                            self.assertEqual(len(report[kind]), 1)
                            row = report[kind][0]
                            checked = [report['totals'], row]
                            if kind == 'daily':
                                self.assertEqual([a['agent'] for a in row['agents']], ['claude'])
                                checked.extend(row['agents'])
                            for counts in checked:
                                self.assertEqual(tuple(counts[field] for field in FIELDS), expected)


if __name__ == '__main__':
    unittest.main()
