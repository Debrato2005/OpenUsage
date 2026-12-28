"""Standalone OU-LOG-012 release scanner checks. Set OPENUSAGE_NATIVE_CCUSAGE."""
import json
import os
import platform
import subprocess
from pathlib import Path
import tempfile
import unittest

from test_ccusage_claude_json import render
from test_ccusage_formats import file_hashes
from test_ccusage_shared_candidate import COMMANDS, measure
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


    yield 'compact-decoy', record(1, 1000, decoy=True), SINGLE
    template = json.loads(compact)
    for variant in ('outer_whitespace', 'crlf', 'escaped_message', 'escaped_input', 'reordered'):
        yield variant, render(template, variant), SINGLE
    yield 'replay', compact * 2, SINGLE
    yield 'malformed', '{"message":{"usage":{\n', None
    yield 'prompt', render({'type': 'user', 'timestamp': template['timestamp'],
                            'message': {'role': 'user', 'content': '"usage":{"input_tokens":999999}'}},
                           'compact'), None
    message = template['message']
    usage = message.pop('usage')
    message['metadata'] = {'usage': usage}
    yield 'metadata-only', render(template, 'compact'), None
    message['usage'] = [11, 3, 7, 13, 'standard', {}]
    yield 'positional-with-decoy', render(template, 'compact'), None
    del message['metadata']
    for value in (None, False, 17, '{}', [], [11, 3, 7, 13, 'standard', {}]):
        message['usage'] = value
        yield f'non-object-{value!r}', render(template, 'compact'), None


class ClaudeReleaseTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        selected = os.environ.get('OPENUSAGE_NATIVE_CCUSAGE')
        if not selected:
            raise ValueError('Set OPENUSAGE_NATIVE_CCUSAGE to the pinned release executable.')
        if (platform.system(), platform.machine()) != ('Linux', 'x86_64'):
            raise ValueError('This release suite requires Linux x86_64.')
        binary = Path(selected)
        if binary.is_symlink() or not binary.is_file():
            raise ValueError('Expected a regular release executable.')
        cls.binary = binary.resolve(strict=True)
        pin = json.loads((ROOT / 'packaging/ccusage-build.json').read_text())
        executable = pin['executables']['x86_64-unknown-linux-gnu']
        if cls.binary.stat().st_size != executable['bytes'] or digest(cls.binary) != executable['sha256']:
            raise ValueError('Expected the Linux x86_64 release scanner')
        with tempfile.TemporaryDirectory() as home:
            version = subprocess.run([cls.binary, '--version'], env={'HOME': home}, cwd=home,
                                     stdin=subprocess.DEVNULL, capture_output=True, check=True,
                                     text=True, timeout=20)
            if version.stdout.strip() != 'ccusage ' + pin['version']:
                raise ValueError('Wrong release scanner version.')

    def check_report(self, report, kind, expected):
        measured = measure(report, kind)
        self.assertEqual(measured['invariantErrors'], [])
        self.assertEqual(measured['totalTokens'], expected[-1] if expected else None)
        if expected is None:
            self.assertEqual(measured['state'], 'no_observations')
            self.assertEqual(report[kind], [])
            return
        self.assertEqual(len(report[kind]), 1)
        row = report[kind][0]
        if kind == 'blocks':
            self.assertIs(row['isGap'], False)
            checked = [measured['tokenCounts']]
        else:
            checked = [report['totals'], row]
            if kind == 'daily':
                self.assertEqual(row['period'], '2026-11-04')
                self.assertEqual([a['agent'] for a in row['agents']], ['claude'])
                checked.extend(row['agents'])
            else:
                self.assertEqual(row['sessionId'], 'synthetic')
        for counts in checked:
            for field, value in zip(FIELDS, expected, strict=True):
                self.assertIs(type(counts[field]), int)
                self.assertEqual(counts[field], value)
        self.assertEqual(row['models' if kind == 'blocks' else 'modelsUsed'],
                         ['claude-sonnet-4-5-20250929'])
        self.assertAlmostEqual(row['costUSD' if kind == 'blocks' else 'totalCost'],
                               0.01215 if expected == SINGLE else 0.024333, places=10)

    def test_release_reports(self):
        controls = {}
        template = json.loads(record(1, 1000))
        progress = {'sessionId': 'synthetic', 'data': {'message': {
            'timestamp': template['timestamp'], 'message': template['message']}}}
        for kind, command in COMMANDS['claude']:
            variants = list(cases())
            for variant in ('compact', 'spaces', 'escaped_usage'):
                variants.append(('progress-' + variant, render(progress, variant),
                                 SINGLE if kind == 'daily' else None))
            for name, lines, expected in variants:
                with tempfile.TemporaryDirectory() as directory:
                    root = Path(directory)
                    path = root / 'projects/synthetic/synthetic.jsonl'
                    path.parent.mkdir(parents=True)
                    path.write_bytes(lines.encode())
                    before = file_hashes(root)
                    results = [run_report(self.binary, root, kind, variable='CLAUDE_CONFIG_DIR',
                                          command=command) for _ in range(2)]
                    with self.subTest(case=name, report=kind):
                        self.assertEqual(file_hashes(root), before)
                        self.assertEqual(results[0]['stdoutSha256'], results[1]['stdoutSha256'])
                        self.assertEqual(results[0]['report'], results[1]['report'])
                    for scan, result in enumerate(results, 1):
                        with self.subTest(case=name, report=kind, scan=scan):
                            self.assertEqual(result['exitCode'], 0, result['stderr'])
                            report = result['report']
                            self.check_report(report, kind, expected)
                            if name in ('compact', 'compact-pair'):
                                controls[kind, expected] = report
                            elif expected and not name.startswith('progress-'):
                                self.assertEqual(report, controls[kind, expected])

    def test_same_home_repeat_and_append(self):
        for kind, command in COMMANDS['claude']:
            with tempfile.TemporaryDirectory() as directory:
                home = Path(directory)
                root = home / 'claude'
                path = root / 'projects/synthetic/synthetic.jsonl'
                path.parent.mkdir(parents=True)
                env = {'HOME': directory, 'CLAUDE_CONFIG_DIR': str(root), 'TZ': 'UTC',
                       'XDG_CACHE_HOME': str(home / 'cache'), 'NO_COLOR': '1', 'LOG_LEVEL': '0'}
                for index, expected in enumerate((SINGLE, PAIR), 1):
                    with path.open('a') as stream:
                        stream.write(record(index, 1000 if index == 1 else 1011))
                    before = file_hashes(root)
                    with self.subTest(report=kind, records=index):
                        outputs = []
                        for _ in range(2):
                            run = subprocess.run([self.binary, *command, '--json', '--offline',
                                                  '--mode', 'calculate', '--timezone', 'UTC', '--no-color'],
                                                 cwd=home, env=env, stdin=subprocess.DEVNULL,
                                                 capture_output=True, check=True, timeout=20)
                            self.assertEqual(file_hashes(root), before)
                            self.check_report(json.loads(run.stdout), kind, expected)
                            outputs.append(run.stdout)
                        self.assertEqual(*outputs)


if __name__ == '__main__':
    unittest.main()
