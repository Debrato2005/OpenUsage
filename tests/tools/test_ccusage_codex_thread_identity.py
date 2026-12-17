"""Check ordinary Codex counts by recorded thread through public commands.

Inputs and homes are private and synthetic. Expected counts come from the
fixture records, not from either scanner.
"""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

from test_ccusage_codex_candidate import run_report, write_rows
from test_ccusage_formats import file_hashes
from test_ccusage_shared_candidate import (COMMANDS, TOOLS, expectation, fixture_pairs,
                                           matches_expectation, prepare)

ROOT = Path(__file__).resolve().parents[2]
FIXTURE = ROOT / 'tests/tools/fixtures/codex-thread-identity-candidate'
PATCH = 'patches/ccusage/20.0.48-codex-thread-identity.patch'
# The only ordinary reports whose counts change. Every other report keeps the
# parent output byte for byte.
CORRECTED = {('renamed_copy', 'sessions'), ('distinct_equal_usage', 'daily')}
ROUTES = (('daily', ['codex', 'daily']), ('daily', ['daily', '--by-agent']),
          ('sessions', ['codex', 'session']))
BOUNDED = ('--since', '20261101', '--until', '20261130')


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def source_rows(selected):
    source = sorted(Path(selected).rglob('*.jsonl'))[0]
    return source, [json.loads(line) for line in source.read_text().splitlines()]


def selected_binary(variable, digest_variable, default_digest):
    selected = os.environ.get(variable)
    if not selected:
        raise unittest.SkipTest(f'Set {variable} for scanner execution.')
    binary = Path(selected).resolve(strict=True)
    if digest(binary) != os.environ.get(digest_variable, default_digest):
        raise ValueError('The selected scanner digest differs from its pin.')
    return binary


class CodexThreadIdentityCommands(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        pin = json.loads((FIXTURE / 'pin.json').read_text())
        cls.binary = selected_binary('OPENUSAGE_CODEX_THREAD_IDENTITY_CANDIDATE',
                                     'OPENUSAGE_CODEX_THREAD_IDENTITY_SHA256',
                                     pin['executableSha256'])
        cls.parent = selected_binary('OPENUSAGE_CODEX_THREAD_IDENTITY_PARENT',
                                     'OPENUSAGE_CODEX_THREAD_IDENTITY_PARENT_SHA256',
                                     pin['parentBuildSha256'])

    def both(self, selected, kind, extra=(), command=None, variable='CODEX_HOME'):
        previous = run_report(self.parent, selected, kind, extra, variable=variable,
                              command=command)
        current = run_report(self.binary, selected, kind, extra, variable=variable,
                             command=command)
        return previous, current

    def test_shared_matrix_meets_independent_counts_and_changes_only_two_reports(self):
        changed = set()
        compared = 0
        with tempfile.TemporaryDirectory(prefix='openusage-thread-matrix-') as directory:
            for case, tool in fixture_pairs():
                root = Path(directory) / tool / case
                root.mkdir(parents=True)
                selected = prepare(root, tool, case)
                before = file_hashes(root)
                for kind, command in COMMANDS[tool]:
                    with self.subTest(case=case, tool=tool, kind=kind):
                        previous, current = self.both(selected, kind, command=command,
                                                      variable=TOOLS[tool][0])
                        compared += 1
                        self.assertTrue(matches_expectation(
                            current, current['measurement'], expectation(tool, case, kind)))
                        if current != previous:
                            changed.add((case, kind))
                            self.assertEqual(tool, 'codex')
                self.assertEqual(before, file_hashes(root))
        self.assertEqual(compared, 47)
        self.assertEqual(changed, CORRECTED)

    def test_corrected_counts_hold_on_every_route_and_date_bounded_reads(self):
        for case, total, sessions in (('renamed_copy', 4600, 1), ('distinct_equal_usage', 9200, 2),
                                      ('copied_roots', 4600, 1), ('repeated_root', 4600, 1)):
            with tempfile.TemporaryDirectory(prefix='openusage-thread-routes-') as directory:
                root = Path(directory)
                selected = prepare(root, 'codex', case)
                before = file_hashes(root)
                for extra in ((), BOUNDED):
                    for kind, command in ROUTES:
                        with self.subTest(case=case, bounded=bool(extra), command=command):
                            result = run_report(self.binary, selected, kind, extra,
                                                command=command)
                            self.assertEqual(result['exitCode'], 0, result['stderr'])
                            self.assertEqual(result['measurement']['totalTokens'], total)
                            self.assertEqual(result['measurement']['invariantErrors'], [])
                            if kind == 'sessions':
                                self.assertEqual(result['measurement']['rowCount'], sessions)
                self.assertEqual(before, file_hashes(root))

    def test_renamed_copy_keeps_the_first_path_key_for_its_session(self):
        with tempfile.TemporaryDirectory(prefix='openusage-thread-label-') as directory:
            root = Path(directory)
            baseline = prepare(root / 'baseline', 'codex', 'baseline')
            copied = prepare(root / 'copied', 'codex', 'renamed_copy')
            for selected in (baseline, copied):
                for single in ((), ('--single-thread',)):
                    result = run_report(self.binary, selected, 'sessions', single)
                    self.assertEqual(result['exitCode'], 0, result['stderr'])
                    rows = result['report']['sessions']
                    self.assertEqual(len(rows), 1)
                    self.assertFalse(rows[0]['sessionId'].endswith('-copy'))

    def test_supported_shapes_lineage_and_missing_identity_keep_parent_reports(self):
        variants = ('complete', 'last-only', 'total-only', 'no-reasoning', 'notes-zst',
                    'unused-large-number', 'unused-deep-array', 'missing-id', 'lineage')
        for variant in variants:
            with self.subTest(variant=variant), tempfile.TemporaryDirectory(
                    prefix='openusage-thread-shape-') as directory:
                root = Path(directory)
                selected = prepare(root, 'codex', 'baseline')
                source, rows = source_rows(selected)
                info = rows[-1]['payload']['info']
                if variant == 'last-only':
                    del info['total_token_usage']
                elif variant == 'total-only':
                    del info['last_token_usage']
                elif variant == 'no-reasoning':
                    for category in ('last_token_usage', 'total_token_usage'):
                        info[category].pop('reasoning_output_tokens', None)
                elif variant == 'notes-zst':
                    source.with_name('notes.zst').write_bytes(b'unrelated notes')
                elif variant == 'missing-id':
                    del rows[0]['payload']['id']
                elif variant == 'lineage':
                    rows[0]['payload']['forked_from_id'] = 'synthetic-missing-parent'
                write_rows(source, rows)
                if variant in ('unused-large-number', 'unused-deep-array'):
                    raw = source.read_text()
                    value = '1e400' if variant == 'unused-large-number' else '[' * 140 + '0' + ']' * 140
                    source.write_text(raw.replace('{', '{"unused":' + value + ',', 1))
                before = file_hashes(root)
                for kind, command in ROUTES:
                    previous, current = self.both(selected, kind, command=command)
                    self.assertEqual(previous['exitCode'], 0, previous['stderr'])
                    self.assertEqual(current, previous)
                self.assertEqual(before, file_hashes(root))

    def test_copies_without_proven_identity_keep_the_content_rule(self):
        # A renamed copy whose header lacks an ID, or declares lineage, still
        # matches the original by content, as in the parent.
        for change in ('missing-id', 'lineage', 'subagent'):
            with self.subTest(change=change), tempfile.TemporaryDirectory(
                    prefix='openusage-thread-unproven-') as directory:
                root = Path(directory)
                selected = prepare(root, 'codex', 'baseline')
                source, rows = source_rows(selected)
                if change == 'missing-id':
                    del rows[0]['payload']['id']
                elif change == 'lineage':
                    rows[0]['payload']['forked_from_id'] = 'synthetic-missing-parent'
                else:
                    rows[0]['payload']['source'] = {'subagent': {'thread_spawn': {
                        'parent_thread_id': 'synthetic-missing-parent'}}}
                write_rows(source.with_name('unproven-copy.jsonl'), rows)
                before = file_hashes(root)
                for extra in ((), BOUNDED):
                    previous, current = self.both(selected, 'daily', extra,
                                                  command=['daily', '--by-agent'])
                    self.assertEqual(current, previous)
                    self.assertEqual(current['measurement']['totalTokens'], 4600)
                self.assertEqual(before, file_hashes(root))

    def test_session_selectors_match_parent(self):
        with tempfile.TemporaryDirectory(prefix='openusage-thread-selectors-') as directory:
            root = Path(directory)
            selected = prepare(root, 'codex', 'baseline')
            source, rows = source_rows(selected)
            ordinary = run_report(self.parent, selected, 'sessions', command=['codex', 'session'])
            path_id = ordinary['report']['sessions'][0]['sessionId']
            thread = rows[0]['payload']['id']
            selectors = (path_id, Path(path_id).name, source.name, thread,
                         'codex://threads/' + thread)
            before = file_hashes(root)
            for selector in selectors:
                with self.subTest(selector=selector):
                    previous, current = self.both(selected, 'sessions', ('--id', selector),
                                                  command=['codex', 'session'])
                    self.assertEqual(previous['exitCode'], 0, previous['stderr'])
                    self.assertEqual(current, previous)
            self.assertEqual(before, file_hashes(root))


class CodexThreadIdentityPin(unittest.TestCase):
    def test_pin_extends_the_legacy_snapshot_parent(self):
        pin = json.loads((FIXTURE / 'pin.json').read_text())
        parent_path = ROOT / pin['parentCandidatePin']['path']
        self.assertEqual(digest(parent_path), pin['parentCandidatePin']['sha256'])
        parent = json.loads(parent_path.read_text())
        self.assertEqual(pin['patches'][:-1], parent['patches'])
        self.assertEqual(pin['patches'][-1]['path'], PATCH)
        self.assertEqual(pin['sourceCommit'], parent['sourceCommit'])
        for patch in pin['patches']:
            self.assertEqual(digest(ROOT / patch['path']), patch['sha256'])

    def test_patch_touches_only_ordinary_codex_aggregation(self):
        text = (ROOT / PATCH).read_text()
        touched = sorted({line.split(' b/', 1)[1] for line in text.splitlines()
                          if line.startswith('diff --git ')})
        self.assertEqual(touched, ['rust/adapters/codex/src/aggregate.rs',
                                   'rust/adapters/codex/src/loader.rs',
                                   'rust/adapters/codex/src/replay.rs'])

    def test_patch_applies_to_reconstructed_parent_source(self):
        source = os.environ.get('OPENUSAGE_CODEX_THREAD_IDENTITY_PARENT_SOURCE')
        if not source:
            self.skipTest('Set OPENUSAGE_CODEX_THREAD_IDENTITY_PARENT_SOURCE to a parent checkout.')
        git = shutil.which('git')
        result = subprocess.run([git, 'apply', '--check', str(ROOT / PATCH)],
                                cwd=source, capture_output=True, timeout=30)
        self.assertEqual(result.returncode, 0, result.stderr)


if __name__ == '__main__':
    unittest.main()
