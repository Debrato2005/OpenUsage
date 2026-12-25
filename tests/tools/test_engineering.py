"""Behavioral checks for the offline engineering commands; all trace data is synthetic."""
import importlib.util
import json
import os
from pathlib import Path
import re
import signal
import subprocess
import sys
import tempfile
import time
import tomllib
import unittest
from unittest.mock import patch

SCRIPTS = Path(__file__).parents[2] / 'scripts'
sys.path.insert(0, str(SCRIPTS))
SPEC = importlib.util.spec_from_file_location('engineering', SCRIPTS / 'engineering.py')
engineering = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(engineering)


class EngineeringTests(unittest.TestCase):
    def setUp(self):
        parent = engineering.storage.diagnostics(engineering.ROOT, create=True).parent / 'tool-test-tmp'
        if engineering.storage.linked(parent):
            self.fail('Test temporary root must not be linked')
        parent.mkdir(exist_ok=True, mode=0o700)
        temporary = tempfile.TemporaryDirectory(prefix='engineering-', dir=parent)
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        (self.root / 'AGENTS.md').write_text('Synthetic workspace')

    def repository(self):
        self.enterContext(patch.dict(os.environ))
        os.environ.pop('GIT_INDEX_FILE', None)
        def git(*args):
            return subprocess.run(['git', *args], cwd=self.root, check=True,
                                  capture_output=True, timeout=10).stdout.decode().strip()
        git('init', '--initial-branch=main')
        git('config', 'user.name', 'Synthetic Tool Test')
        git('config', 'user.email', 'tool@example.invalid')
        git('add', 'AGENTS.md')
        git('-c', 'core.hooksPath=', 'commit', '-m', 'Synthetic initial source')
        return git

    def test_compare_selects_provider_and_workspace_journeys(self):
        for path in ('desktop/src/quota-compare.tsx', 'desktop/src/quota-compare.css'):
            commands = engineering.plan([path])['commands']
            selected = next(c['argv'] for c in commands if c['id'] == 'renderer_targeted')
            self.assertIn('tests/renderer/multi-provider-accounts.spec.ts', selected)
            self.assertIn('tests/renderer/workspace-design.spec.ts', selected)

    def test_frozen_guard_rejects_inline_mutation_and_command_change(self):
        git = self.repository()
        source = self.root / 'lib.rs'
        source.write_text('fn value() -> u8 { 1 }\n#[cfg(test)]\nmod tests {\n    #[test]\n    fn check() { assert_eq!(super::value(), 1); }\n}\n')
        manifest = self.root / 'tests/protected-paths'
        manifest.parent.mkdir(exist_ok=True)
        manifest.write_bytes((SCRIPTS.parent / 'tests/protected-paths').read_bytes())
        git('add', 'lib.rs', 'tests/protected-paths')
        git('-c', 'core.hooksPath=', 'commit', '-m', 'Freeze')
        bash = 'bash'
        if os.name == 'nt':
            # Windows finds the WSL launcher in System32 before the bash of Git.
            bash = Path(git('--exec-path')).parents[2] / 'bin/bash.exe'
            os.environ['MSYS_NO_PATHCONV'] = '1'
        def guard():
            result = subprocess.run([bash, (SCRIPTS.parent / 'tests/check-frozen.sh').as_posix(), 'HEAD'],
                                    cwd=self.root, capture_output=True, timeout=30)
            self.guard_output = (result.stdout + result.stderr).decode(errors='replace')
            return result.returncode
        source.write_text(source.read_text().replace('{ 1 }', '{ 2 }'))
        self.assertEqual(guard(), 0, self.guard_output)
        source.write_text(source.read_text().replace('(), 1', '(), 2'))
        self.assertNotEqual(guard(), 0)
        git('add', 'lib.rs')
        git('restore', '--source=HEAD', '--worktree', 'lib.rs')
        self.assertNotEqual(guard(), 0)
        git('restore', '--staged', 'lib.rs')
        (self.root / 'package.json').write_text('{}')
        self.assertNotEqual(guard(), 0)

    def test_docs_and_tooling_avoid_application_builds_but_storage_keeps_native_gate(self):
        docs = engineering.plan(['docs/guide.md'])
        self.assertEqual([c['id'] for c in docs['commands']], ['whitespace'])
        tooling = engineering.plan(['scripts/engineering.py'])
        self.assertEqual([c['id'] for c in tooling['commands']], ['whitespace', 'python_tools'])
        readme = engineering.plan(['crates/openusage-storage/README.md'])
        self.assertEqual([c['id'] for c in readme['commands']], ['whitespace'])
        rust = engineering.plan(['crates/openusage-storage/src/backup.rs'])
        command = next(c['argv'] for c in rust['commands'] if c['id'] == 'rust_tests')
        self.assertIn('openusage-storage', command)
        self.assertNotIn('--workspace', command)
        self.assertTrue(rust['manualGates'])
        self.assertIn(['cargo', 'fmt', '--all', '--check'], [c['argv'] for c in rust['commands']])
        locks = engineering.plan(['bun.lock'])
        self.assertIn('dependency_policy', [c['id'] for c in locks['commands']])
        renderer = engineering.plan(['desktop/src/main.tsx'], ['tests/renderer/overview.spec.ts'])
        self.assertIn('renderer_targeted', [c['id'] for c in renderer['commands']])
        self.assertNotIn('renderer_milestone', [c['id'] for c in renderer['commands']])
        full = engineering.plan(['desktop/src/main.tsx'], milestone=True)
        self.assertEqual([c['id'] for c in full['commands']], ['whitespace', 'renderer_milestone'])

    def test_real_git_includes_staged_unstaged_untracked_deleted_and_base_changes(self):
        git = self.repository()
        base = git('rev-parse', 'HEAD')
        (self.root / 'tracked.md').write_text('Original')
        git('add', 'tracked.md')
        git('-c', 'core.hooksPath=', 'commit', '-m', 'Synthetic tracked source')
        (self.root / 'AGENTS.md').write_text('Changed source')
        git('add', 'AGENTS.md')
        (self.root / 'tracked.md').unlink()
        (self.root / 'untracked.md').write_text('Synthetic new source')
        self.assertEqual(engineering.changed_paths(self.root), ['AGENTS.md', 'tracked.md', 'untracked.md'])
        self.assertEqual(engineering.changed_paths(self.root, staged=True), ['AGENTS.md'])
        self.assertEqual(engineering.changed_paths(self.root, base), ['AGENTS.md', 'untracked.md'])

    def test_synthetic_repository_leaves_the_parent_index_alone(self):
        parent_index = self.root / 'parent-index'
        protected = b'Synthetic parent index sentinel'
        parent_index.write_bytes(protected)
        self.enterContext(patch.dict(os.environ, {'GIT_INDEX_FILE': str(parent_index)}))
        git = self.repository()
        self.assertEqual(git('ls-files'), 'AGENTS.md')
        self.assertEqual(parent_index.read_bytes(), protected)

    def test_every_workspace_member_selects_rust_checks_and_manifest_policy(self):
        root = SCRIPTS.parent
        workspace = tomllib.loads((root / 'Cargo.toml').read_text())['workspace']['members']
        self.assertEqual(set(engineering.PACKAGES), {member + '/' for member in workspace})
        for member in workspace:
            package = tomllib.loads((root / member / 'Cargo.toml').read_text())['package']['name']
            for changed in ('src/changed.rs', 'tests/changed.rs', 'Cargo.toml'):
                with self.subTest(member=member, changed=changed):
                    result = engineering.plan([f'{member}/{changed}'])
                    commands = {c['id']: c['argv'] for c in result['commands']}
                    if package == 'openusage-desktop' and sys.platform == 'linux':
                        self.assertEqual(list(commands)[-4:], ['desktop_assets', 'desktop_build', 'desktop_launch', 'desktop_storage'])
                        self.assertEqual('dependency_policy' in commands, changed == 'Cargo.toml')
                        continue
                    self.assertEqual(commands['rust_tests'], ['cargo', 'test', '--locked', '-p', package])
                    self.assertEqual(commands['rust_clippy'], ['cargo', 'clippy', '--locked', '-p', package, '--all-targets', '--', '-D', 'warnings'])
                    self.assertIn('rust_format', commands)
                    self.assertTrue(any('native acceptance' in gate for gate in result['manualGates']))
                    self.assertEqual('dependency_policy' in commands, changed == 'Cargo.toml')
            full = engineering.plan([f'{member}/src/changed.rs'], milestone=True)
            self.assertIn(['cargo', 'test', '--locked', '--workspace'], [c['argv'] for c in full['commands']])
            docs = engineering.plan([f'{member}/README.md'])
            self.assertEqual([c['id'] for c in docs['commands']], ['whitespace'])

    def test_leaderboard_code_schema_tests_and_config_select_service_tests(self):
        for changed in ('src/worker.mjs', 'test/worker.test.mjs', 'migrations/0001_init.sql', 'wrangler.toml'):
            with self.subTest(changed=changed):
                result = engineering.plan([f'website/leaderboard/{changed}'])
                self.assertEqual([c['id'] for c in result['commands']], ['whitespace', 'leaderboard_tests'])
                self.assertEqual(result['commands'][1]['argv'], ['bun', 'run', 'test:leaderboard'])
                self.assertTrue(any('hosted D1' in gate for gate in result['manualGates']))
        docs = engineering.plan(['website/leaderboard/README.md'])
        self.assertEqual([c['id'] for c in docs['commands']], ['whitespace'])
        self.assertEqual(docs['manualGates'], [])

    def test_unknown_crates_and_services_keep_an_explicit_gate(self):
        for changed in ('crates/future-source/src/lib.rs', 'services/future-service/server.mjs'):
            with self.subTest(changed=changed):
                result = engineering.plan([changed])
                self.assertIn('Unclassified changes require an explicit verification decision', result['manualGates'])

    def test_web_snapshot_code_and_fixtures_select_service_tests(self):
        for changed in ('src/snapshots.mjs', 'test/snapshots.test.mjs', 'test/fixtures/snapshot-v1.json'):
            with self.subTest(changed=changed):
                result = engineering.plan([f'website/private-sync/{changed}'])
                self.assertEqual([c['id'] for c in result['commands']],
                                 ['whitespace', 'web_service_tests', 'web_build', 'web_browser'])
                self.assertEqual(result['commands'][1]['argv'], ['node', '--test', 'website/private-sync/test/*.test.mjs'])
                self.assertTrue(any('hosted' in gate.lower() for gate in result['manualGates']))
                self.assertNotIn('Unclassified changes require an explicit verification decision', result['manualGates'])

    def test_web_workspace_source_selects_build_and_browser_checks(self):
        result = engineering.plan(['apps/web/src/main.tsx'])
        self.assertEqual([c['id'] for c in result['commands']], ['whitespace', 'web_build', 'web_browser'])
        self.assertEqual(result['manualGates'], [])

    def test_deleted_native_journey_keeps_its_gate_without_a_syntax_check(self):
        git = self.repository()
        journeys = self.root / 'tests/native'
        journeys.mkdir(parents=True)
        (journeys / 'kept.mjs').write_text('export {};')
        (journeys / 'retired.mjs').write_text('export {};')
        git('add', 'tests')
        git('-c', 'core.hooksPath=', 'commit', '-m', 'Synthetic journeys')
        (journeys / 'kept.mjs').write_text('export const changed = true;')
        (journeys / 'retired.mjs').unlink()
        args = type('Args', (), {'base': None, 'staged': False, 'renderer_test': [], 'milestone': False, 'run': False})()
        result = engineering.verify(self.root, args)
        self.assertEqual([c['argv'][-1] for c in result['commands'] if c['id'] == 'native_syntax'], ['tests/native/kept.mjs'])
        self.assertTrue(any('Native harness' in gate for gate in result['manualGates']))

    def test_trace_never_returns_content_and_does_not_sum_cumulative_tokens(self):
        secret = 'SYNTHETIC-PRIVATE-MESSAGE-AND-TOKEN'
        path = self.root / 'fixture.jsonl'
        records = [
            {'type': 'response_item', 'timestamp': '2026-10-22T00:00:00Z', 'payload': {'type': 'function_call', 'name': 'exec', 'arguments': 'cargo test --workspace ' + secret}},
            {'type': 'response_item', 'timestamp': '2026-10-22T00:00:04Z', 'payload': {'type': 'function_call', 'name': 'exec', 'arguments': 'cargo test --workspace ' + secret}},
            {'type': 'event_msg', 'payload': {'type': 'token_count', 'info': {'total_token_usage': {'total_tokens': 100}}}},
            {'type': 'token_usage_record', 'payload': {'thread_token_usage': {'total_tokens': 150}}},
            {'type': 'response_item', 'payload': {'type': 'function_call_output', 'output': {'exit_code': 1, 'secret': secret}}},
        ]
        path.write_text('\n'.join(json.dumps(r) for r in records) + '\nmalformed\n')
        result = engineering.trace(path)
        self.assertNotIn(secret, json.dumps(result))
        self.assertNotIn(str(path), json.dumps(result))
        self.assertEqual(result['metrics']['repeatedExactCalls'], 1)
        self.assertEqual(result['metrics']['failureSignalOutputs'], 1)
        self.assertEqual(result['metrics']['malformedRecords'], 1)
        self.assertEqual(result['reportedTokenHighWatermark']['total_tokens'], 150)
        self.assertEqual(result['elapsedSpanSeconds'], 4)

    def test_trace_refuses_link_and_oversized_record(self):
        path = self.root / 'fixture.jsonl'
        path.write_bytes(b'x' * 512)
        with patch.object(engineering, 'MAX_LINE', 128), self.assertRaises(ValueError):
            engineering.trace(path)
        link = self.root / 'linked.jsonl'
        try:
            link.symlink_to(path)
        except OSError:
            self.skipTest('Symlink privilege unavailable')
        with self.assertRaises(ValueError):
            engineering.trace(link)
        (self.root / '.tools').symlink_to(self.root / 'elsewhere', target_is_directory=True)
        with self.assertRaises(ValueError):
            engineering.environment(self.root)

    def test_inherited_agent_context_does_not_become_child_token_usage(self):
        path = self.root / 'replayed.jsonl'
        records = [
            {'type': 'session_meta', 'payload': {'id': 'synthetic-child'}},
            {'type': 'session_meta', 'payload': {'id': 'synthetic-parent'}},
            {'type': 'token_usage_record', 'payload': {'thread_id': 'synthetic-parent', 'thread_token_usage': {'total_tokens': 900}}},
            {'type': 'event_msg', 'payload': {'type': 'token_count', 'info': {'total_token_usage': {'total_tokens': 999}}}},
            {'type': 'token_usage_record', 'payload': {'thread_id': 'synthetic-child', 'thread_token_usage': {'total_tokens': 150}}},
        ]
        path.write_text('\n'.join(json.dumps(r) for r in records))
        result = engineering.trace(path)
        self.assertTrue(result['containsInheritedHistory'])
        self.assertEqual(result['reportedTokenHighWatermark'], {'total_tokens': 150})

    def test_command_output_is_discarded_and_timeout_is_bounded(self):
        private = 'SYNTHETIC-RAW-CHILD-OUTPUT'
        result = engineering.execute([sys.executable, '-c', f'print({private!r})'], self.root, os.environ.copy(), 5)
        self.assertEqual(result['status'], 'passed')
        self.assertNotIn(private, json.dumps(result))
        self.assertGreater(result['outputBytes'], 0)
        result = engineering.execute([sys.executable, '-c', 'import time; time.sleep(30)'], self.root,
                                     os.environ.copy(), .1, interruption={'signal': None})
        self.assertEqual(result['status'], 'timeout')
        self.assertLess(result['elapsedSeconds'], 8)

    @unittest.skipIf(os.name == 'nt', 'Linux/macOS process-group assertion; Windows tree termination needs CI')
    def test_timeout_stops_descendants_without_waiting_indefinitely(self):
        marker = self.root / 'child-survived.txt'
        child = 'import time; from pathlib import Path; time.sleep(1); Path(' + repr(str(marker)) + ').write_text("survived")'
        parent = 'import subprocess, sys, time; subprocess.Popen([sys.executable,"-c",' + repr(child) + ']); time.sleep(30)'
        result = engineering.execute([sys.executable, '-c', parent], self.root, os.environ.copy(), .2)
        self.assertEqual(result['status'], 'timeout')
        time.sleep(1.1)
        self.assertFalse(marker.exists())

    @unittest.skipIf(os.name == 'nt', 'POSIX signal and process-group behavior needs a POSIX host')
    def test_sigterm_stops_children_and_preserves_completed_checks(self):
        self.assert_signal_interrupts_verification(signal.SIGTERM)

    @unittest.skipIf(os.name == 'nt', 'POSIX signal and process-group behavior needs a POSIX host')
    def test_sigint_stops_children_and_preserves_completed_checks(self):
        self.assert_signal_interrupts_verification(signal.SIGINT)

    def test_interruption_does_not_start_another_child(self):
        marker = self.root / 'unexpected-child.txt'
        command = [sys.executable, '-c', f'from pathlib import Path; Path({str(marker)!r}).touch()']
        result = engineering.execute(command, self.root, os.environ.copy(), 5,
                                     interruption={'signal': signal.SIGTERM})
        self.assertEqual(result['status'], 'interrupted')
        self.assertFalse(marker.exists())

    def assert_signal_interrupts_verification(self, signum):
        (self.root / '.git').mkdir()
        ready = self.root / 'ready.json'
        pending = self.root / 'ready.pending'
        survived = self.root / 'descendant-survived.txt'
        unexpected = self.root / 'unexpected-step.txt'
        private = 'SYNTHETIC-PRIVATE-CHILD-OUTPUT'
        descendant = ('import time; from pathlib import Path; time.sleep(1); '
                      f'Path({str(survived)!r}).write_text("survived"); time.sleep(30)')
        active = ('import json, os, subprocess, sys, time; from pathlib import Path; '
                  f'child = subprocess.Popen([sys.executable, "-c", {descendant!r}]); '
                  f'Path({str(pending)!r}).write_text(json.dumps({{"pid": os.getpid()}})); '
                  f'os.replace({str(pending)!r}, {str(ready)!r}); '
                  'print(os.environ["OPENUSAGE_SYNTHETIC_OUTPUT"], flush=True); time.sleep(30)')
        commands = [
            {'id': 'completed', 'argv': [sys.executable, '-c', 'print("completed")']},
            {'id': 'active', 'argv': [sys.executable, '-c', active]},
            {'id': 'unstarted', 'argv': [sys.executable, '-c',
                f'from pathlib import Path; Path({str(unexpected)!r}).touch()']},
        ]
        wrapper = (f'import sys; from pathlib import Path; sys.path.insert(0, {str(SCRIPTS)!r}); '
                   'import engineering; '
                   f'engineering.ROOT = Path({str(self.root)!r}); '
                   'engineering.changed_paths = lambda *args: []; '
                   'engineering.git = lambda *args: ""; '
                   f'engineering.plan = lambda *args: {{"commands": {commands!r}, "manualGates": []}}; '
                   'sys.argv = ["engineering.py", "verify", "--run", "--timeout", "20"]; '
                   'raise SystemExit(engineering.main())')
        process = subprocess.Popen([sys.executable, '-c', wrapper], stdout=subprocess.PIPE,
                                   stderr=subprocess.PIPE, start_new_session=True,
                                   env={**os.environ, 'OPENUSAGE_SYNTHETIC_OUTPUT': private})
        child_pid = None
        try:
            deadline = time.monotonic() + 5
            while not ready.exists():
                if process.poll() is not None or time.monotonic() >= deadline:
                    self.fail('Synthetic child did not become ready')
                time.sleep(.01)
            child_pid = json.loads(ready.read_text())['pid']
            directory = next((self.root / '.recovery/diagnostics').glob('engineering-*'))
            log = directory / 'checks.log'
            checkpoint = json.loads(log.read_text()) if log.exists() else None
            started = time.monotonic()
            process.send_signal(signum)
            stdout, stderr = process.communicate(timeout=8)
            self.assertLess(time.monotonic() - started, 8)
            self.assertEqual(process.returncode, 128 + signum)
            result = json.loads(stdout)
            self.assertEqual(result['status'], 'interrupted')
            self.assertEqual(result['signal'], signum)
            self.assertEqual([(step['id'], step['status']) for step in result['results']],
                             [('completed', 'passed'), ('active', 'interrupted')])
            self.assertEqual(checkpoint['results'][0]['status'], 'passed')
            self.assertEqual(checkpoint['activeCommand'], 'active')
            saved = json.loads(log.read_text())
            self.assertEqual(saved['results'], result['results'])
            self.assertEqual(saved['status'], 'interrupted')
            self.assertEqual(json.loads((directory / engineering.storage.MARKER).read_text())['state'], 'finished')
            self.assertNotIn(private, stdout.decode() + stderr.decode() + log.read_text())
            with self.assertRaises(ProcessLookupError):
                os.kill(child_pid, 0)
            time.sleep(1.1)
            self.assertFalse(survived.exists())
            self.assertFalse(unexpected.exists())
        finally:
            if child_pid is not None:
                try:
                    os.killpg(child_pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
            if process.poll() is None:
                os.killpg(process.pid, signal.SIGKILL)
            process.communicate(timeout=5)

    def test_failed_run_stops_after_first_check_and_retention_stays_bounded(self):
        self.repository()
        args = type('Args', (), {'base': None, 'staged': False, 'renderer_test': [], 'milestone': False, 'run': True, 'timeout': 10})()
        (self.root / 'scripts').mkdir()
        (self.root / 'scripts/test.py').write_text('# Synthetic tooling source\n')
        for _ in range(5):
            with patch.object(engineering, 'execute', return_value={'status': 'failed', 'elapsedSeconds': 0}) as call:
                result = engineering.verify(self.root, args)
                self.assertEqual(call.call_count, 1)
                self.assertEqual(result['status'], 'failed')
        directory = engineering.storage.diagnostics(self.root)
        runs = [p for p in directory.iterdir() if p.is_dir()]
        self.assertEqual(len(runs), 3)
        self.assertLess(sum(p.stat().st_size for d in runs for p in d.iterdir()), 16384)

    def test_tracked_private_files_fail_before_execution(self):
        git = self.repository()
        args = type('Args', (), {'base': None, 'staged': False, 'renderer_test': [], 'milestone': False, 'run': True, 'timeout': 10})()
        (self.root / '.gitignore').write_text('auth.json\n')
        (self.root / 'auth.json').write_text('Synthetic forbidden artifact without credentials')
        git('add', '--force', 'auth.json')
        args.run = False
        with self.assertRaises(ValueError):
            engineering.verify(self.root, args)

    def test_tool_home_resolves_worktree_to_main_checkout(self):
        git = self.repository()
        main_rust = self.root / '.tools/rust'
        main_rust.mkdir(parents=True)
        worktree = self.root.parent / (self.root.name + '-wt')
        self.addCleanup(lambda: subprocess.run(['git', 'worktree', 'remove', '--force', str(worktree)],
                                               cwd=self.root, capture_output=True) if worktree.exists() else None)
        git('worktree', 'add', '-b', 'synthetic-wt', str(worktree))
        self.assertEqual(engineering.tool_home(self.root), self.root)
        self.assertEqual(engineering.tool_home(worktree), self.root)
        (worktree / '.tools/rust').mkdir(parents=True)
        self.assertEqual(engineering.tool_home(worktree), worktree)

    def test_cargo_build_jobs_defaults_and_honors_override(self):
        with patch.dict(os.environ, {}, clear=False):
            os.environ.pop('CARGO_BUILD_JOBS', None)
            with patch.object(os, 'cpu_count', return_value=12):
                self.assertEqual(engineering.environment(self.root)['CARGO_BUILD_JOBS'], '4')
            with patch.object(os, 'cpu_count', return_value=2):
                self.assertEqual(engineering.environment(self.root)['CARGO_BUILD_JOBS'], '2')
            with patch.object(os, 'cpu_count', return_value=None):
                self.assertEqual(engineering.environment(self.root)['CARGO_BUILD_JOBS'], '1')
            os.environ['CARGO_BUILD_JOBS'] = '7'
            with patch.object(os, 'cpu_count', return_value=12):
                self.assertEqual(engineering.environment(self.root)['CARGO_BUILD_JOBS'], '7')

    def test_verify_plan_only_status(self):
        self.repository()
        args = type('Args', (), {'base': None, 'staged': False, 'renderer_test': [],
                                 'milestone': False, 'run': False, 'timeout': 10})()
        result = engineering.verify(self.root, args)
        self.assertEqual(result['status'], 'plan_only')

    def test_refresh_sources_vendor_tree_marker_preserves_and_invalidates(self):
        git = self.repository()
        vendor_file = self.root / 'vendor/crate/lib.rs'
        vendor_file.parent.mkdir(parents=True)
        vendor_file.write_text('pub fn v() -> u8 { 1 }\n')
        git('add', 'vendor/crate/lib.rs')
        git('-c', 'core.hooksPath=', 'commit', '-m', 'Add synthetic vendor')
        tree_v1 = git('rev-parse', '--verify', 'HEAD:vendor')
        other = self.root / 'AGENTS.md'

        main_tools = self.root / 'main-host'
        record = main_tools / '.tools/build-target/.vendor-tree'
        old_ns = 1_700_000_000_000_000_000

        # First run creates marker with tree SHA and aligns vendor file mtime.
        engineering.refresh_sources(self.root, main_tools)
        self.assertEqual(record.read_text(encoding='utf-8').strip(), tree_v1)

        # Backdate marker and files; clean unchanged vendor preserves marker mtime.
        os.utime(record, ns=(old_ns, old_ns))
        os.utime(other, ns=(old_ns, old_ns))
        engineering.refresh_sources(self.root, main_tools)
        self.assertEqual(record.stat().st_mtime_ns, old_ns)
        self.assertEqual(vendor_file.stat().st_mtime_ns, old_ns)
        self.assertGreater(other.stat().st_mtime_ns, old_ns)

        # Dirty vendor invalidates marker so Cargo rebuilds dirty vendor.
        vendor_file.write_text('pub fn v() -> u8 { 2 }\n')
        engineering.refresh_sources(self.root, main_tools)
        self.assertEqual(record.read_text(encoding='utf-8').strip(), f'{tree_v1}:dirty')
        dirty_ns = record.stat().st_mtime_ns
        self.assertGreater(dirty_ns, old_ns)
        self.assertEqual(vendor_file.stat().st_mtime_ns, dirty_ns)

        # Returning to clean tree_v1 after dirty run invalidates marker again.
        os.utime(record, ns=(old_ns, old_ns))
        git('checkout', '--', 'vendor/crate/lib.rs')
        engineering.refresh_sources(self.root, main_tools)
        self.assertEqual(record.read_text(encoding='utf-8').strip(), tree_v1)
        self.assertGreater(record.stat().st_mtime_ns, old_ns)
        self.assertEqual(vendor_file.stat().st_mtime_ns, record.stat().st_mtime_ns)

        # New committed vendor tree invalidates marker and updates to new SHA.
        os.utime(record, ns=(old_ns, old_ns))
        vendor_file.write_text('pub fn v() -> u8 { 3 }\n')
        git('add', 'vendor/crate/lib.rs')
        git('-c', 'core.hooksPath=', 'commit', '-m', 'Update synthetic vendor')
        tree_v2 = git('rev-parse', '--verify', 'HEAD:vendor')
        self.assertNotEqual(tree_v1, tree_v2)
        engineering.refresh_sources(self.root, main_tools)
        self.assertEqual(record.read_text(encoding='utf-8').strip(), tree_v2)
        self.assertGreater(record.stat().st_mtime_ns, old_ns)
        self.assertEqual(vendor_file.stat().st_mtime_ns, record.stat().st_mtime_ns)

    def test_acceptance_script_syntax_and_journey_timeouts(self):
        script = SCRIPTS.parent / 'tests/acceptance.sh'
        result = subprocess.run(['bash', '-n', str(script)], capture_output=True, text=True, timeout=10)
        self.assertEqual(result.returncode, 0, result.stderr)
        content = script.read_text(encoding='utf-8')
        self.assertIn('case $journey in monitoring|background) limit=1200 ;; *) limit=300 ;; esac', content)
        self.assertIn('OPENUSAGE_GROUP_TIMEOUT:-${limit:-300}', content)
        self.assertIn('tail -n 5 "$evidence/$name.log"', content)
        self.assertIn('tail -n 40 "$evidence/$name.log"', content)
        self.assertIn('Log: $evidence/$name.log', content)
        self.assertIn('CARGO_TERM_PROGRESS_WHEN=${CARGO_TERM_PROGRESS_WHEN:-never}', content)
        self.assertIn('-C link-arg=-fuse-ld=lld', content)
        self.assertIn('OPENUSAGE_NATIVE_JOBS:-1', content)
        self.assertIn('if [[ $journey == idle-budget ]]; then', content)
        self.assertIn('verifier_args=(--bins)', content)

    def test_environment_sets_quiet_progress_and_lld_safely(self):
        with patch.dict(os.environ, {}, clear=False):
            os.environ.pop('CARGO_TERM_PROGRESS_WHEN', None)
            os.environ.pop('RUSTFLAGS', None)
            os.environ.pop('CARGO_ENCODED_RUSTFLAGS', None)
            with patch.object(engineering.sys, 'platform', 'linux'), patch.object(engineering.shutil, 'which', return_value='/usr/bin/ld.lld'):
                env = engineering.environment(self.root)
                self.assertEqual(env['CARGO_TERM_PROGRESS_WHEN'], 'never')
                self.assertEqual(env['RUSTFLAGS'], '-C link-arg=-fuse-ld=lld')
            os.environ['CARGO_TERM_PROGRESS_WHEN'] = 'always'
            os.environ['RUSTFLAGS'] = '-C target-cpu=native'
            with patch.object(engineering.sys, 'platform', 'linux'), patch.object(engineering.shutil, 'which', return_value='/usr/bin/ld.lld'):
                env = engineering.environment(self.root)
                self.assertEqual(env['CARGO_TERM_PROGRESS_WHEN'], 'always')
                self.assertEqual(env['RUSTFLAGS'], '-C target-cpu=native -C link-arg=-fuse-ld=lld')
            os.environ['RUSTFLAGS'] = '-C link-arg=-fuse-ld=mold'
            with patch.object(engineering.sys, 'platform', 'linux'), patch.object(engineering.shutil, 'which', return_value='/usr/bin/ld.lld'):
                self.assertEqual(engineering.environment(self.root)['RUSTFLAGS'], '-C link-arg=-fuse-ld=mold')
            os.environ['RUSTFLAGS'] = ''
            os.environ['CARGO_ENCODED_RUSTFLAGS'] = '-Cdebuginfo=1'
            with patch.object(engineering.sys, 'platform', 'linux'), patch.object(engineering.shutil, 'which', return_value='/usr/bin/ld.lld'):
                self.assertEqual(engineering.environment(self.root)['RUSTFLAGS'], '')
            os.environ.pop('CARGO_ENCODED_RUSTFLAGS', None)
            with patch.object(engineering.sys, 'platform', 'linux'), patch.object(engineering.shutil, 'which', return_value=None):
                self.assertEqual(engineering.environment(self.root)['RUSTFLAGS'], '')
            with patch.object(engineering.sys, 'platform', 'darwin'), patch.object(engineering.shutil, 'which', return_value='/usr/bin/ld.lld'):
                self.assertEqual(engineering.environment(self.root)['RUSTFLAGS'], '')

    def test_cargo_profiles_strip_dependency_debuginfo_and_optimize_sqlite(self):
        root = SCRIPTS.parent
        for rel in ('Cargo.toml', 'tests/native/backup-verifier/Cargo.toml'):
            with self.subTest(manifest=rel):
                data = tomllib.loads((root / rel).read_text(encoding='utf-8'))
                for profile in ('dev', 'test'):
                    self.assertEqual(data['profile'][profile]['debug'], 1)
                    self.assertIs(data['profile'][profile]['incremental'], False)
                    self.assertEqual(data['profile'][profile]['package']['*']['debug'], 0)
                    self.assertEqual(data['profile'][profile]['package']['sha2']['opt-level'], 3)
                    self.assertEqual(data['profile'][profile]['package']['libsqlite3-sys']['opt-level'], 3)
        root_data = tomllib.loads((root / 'Cargo.toml').read_text(encoding='utf-8'))
        self.assertEqual(root_data['profile']['test']['package']['glib']['opt-level'], 2)

    def test_acceptance_verifier_map_covers_every_native_journey(self):
        root = SCRIPTS.parent
        script = (root / 'tests/acceptance.sh').read_text(encoding='utf-8')
        case_match = re.search(r'case \$journey in\n(.*?)      \*\) verifier_all=1 ;;', script, re.DOTALL)
        self.assertIsNotNone(case_match)
        mapped = {}
        for line in case_match.group(1).splitlines():
            line = line.strip()
            if not line or line.startswith('#'):
                continue
            head, _, tail = line.partition(')')
            bins = set(re.findall(r'openusage-native-[a-z-]+', tail))
            for journey in head.split('|'):
                mapped[journey] = bins
        env_to_bin = {
            'OPENUSAGE_BACKUP_VERIFIER': 'openusage-native-backup-verifier',
            'OPENUSAGE_BACKUP_SCANNER': 'openusage-native-backup-scan',
            'OPENUSAGE_ACTIVITY_VERIFIER': 'openusage-native-activity-verifier',
            'OPENUSAGE_LOGIN_VERIFIER': 'openusage-native-activity-verifier',
            'OPENUSAGE_LIVE_VERIFIER': 'openusage-native-live-verifier',
            'OPENUSAGE_CHECKPOINT_VERIFIER': 'openusage-native-checkpoint-verifier',
            'OPENUSAGE_NATIVE_ACTIVITY_HISTORY_FIXTURE': 'openusage-native-activity-history-fixture',
            'OPENUSAGE_NATIVE_HISTORY_FIXTURE': 'openusage-native-quota-history-fixture',
            'OPENUSAGE_NATIVE_ALERT_FIXTURE': 'openusage-native-alert-fixture',
            'OPENUSAGE_NATIVE_PROJECTS_FIXTURE': 'openusage-native-projects-fixture',
            'OPENUSAGE_NATIVE_INSIGHTS_FIXTURE': 'openusage-native-insights-fixture',
            'OPENUSAGE_BACKUP_FIXTURE_GENERATOR': 'openusage-native-backup-fixtures',
            'OPENUSAGE_NATIVE_TRAY_FIXTURE': 'openusage-native-tray-fixture',
        }
        native = root / 'tests/native'
        files = {p.name: p.read_text(encoding='utf-8') for p in sorted(native.glob('*.mjs'))}
        imports = {name: re.findall(r"from\s+['\"]\./([^'\"]+\.mjs)['\"]", text) for name, text in files.items()}
        for name, text in files.items():
            seen, stack = set(), [name]
            while stack:
                cur = stack.pop()
                if cur in seen or cur not in files:
                    continue
                seen.add(cur)
                stack.extend(imports.get(cur, []))
            expected = {b for d in seen for k, b in env_to_bin.items() if k in files[d]}
            stem = name[:-4]
            if stem in mapped:
                with self.subTest(journey=stem):
                    self.assertTrue(expected.issubset(mapped[stem]),
                                    f'{stem} requires {sorted(expected)} but maps to {sorted(mapped[stem])}')

    def test_release_workflow_yaml_cache_and_no_duplicate_build(self):
        root = SCRIPTS.parent
        ci_text = (root / '.github/workflows/ci.yml').read_text(encoding='utf-8')
        release_text = (root / '.github/workflows/release.yml').read_text(encoding='utf-8')
        self.assertNotIn('\t', release_text)
        ci_pin = re.search(r'uses:\s*(Swatinem/rust-cache@[0-9a-f]{40})', ci_text)
        self.assertIsNotNone(ci_pin)
        release_pins = re.findall(r'uses:\s*(Swatinem/rust-cache@[^\s]+)', release_text)
        self.assertEqual(release_pins, [ci_pin.group(1)])
        self.assertIn('key: linux-release', release_text)
        self.assertIn('--config \'{"build":{"beforeBuildCommand":""}}\'', release_text)
        try:
            import yaml
        except ImportError:
            return
        ci = yaml.safe_load(ci_text)
        release = yaml.safe_load(release_text)
        ci_cache_uses = next(s['uses'] for s in ci['jobs']['linux']['steps']
                             if s.get('uses', '').startswith('Swatinem/rust-cache@'))
        steps = release['jobs']['linux-release']['steps']
        cache_steps = [s for s in steps if s.get('uses', '').startswith('Swatinem/rust-cache@')]
        self.assertEqual(len(cache_steps), 1)
        self.assertEqual(cache_steps[0]['uses'], ci_cache_uses)
        self.assertEqual(cache_steps[0]['with']['key'], 'linux-release')
        tauri_step = next(s for s in steps if 'tauri build' in s.get('run', ''))
        self.assertIn('--config \'{"build":{"beforeBuildCommand":""}}\'', tauri_step['run'])

    def test_local_log_consent_syntax_and_bounded_error_dump(self):
        script = SCRIPTS.parent / 'tests/native/local-log-consent.mjs'
        result = subprocess.run(['node', '--check', str(script)], capture_output=True, text=True, timeout=10)
        self.assertEqual(result.returncode, 0, result.stderr)
        content = script.read_text(encoding='utf-8')
        self.assertIn('const bound = (value, limit = 512) =>', content)
        self.assertIn('tools=${bound(view.tools)} scan=${bound(view.scan)} page=${bound(page)}', content)


if __name__ == '__main__':
    unittest.main()
