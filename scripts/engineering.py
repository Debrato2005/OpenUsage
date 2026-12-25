#!/usr/bin/env python3
"""Offline environment checks, change-aware verification and content-free trace metrics."""
import argparse
from collections import Counter
from contextlib import contextmanager
from datetime import datetime
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import shutil
import signal
import stat
import subprocess
import sys
import threading
import time

import storage

ROOT = Path(__file__).absolute().parents[1]
MAX_LINE = 16 * 1024 * 1024
PACKAGES = {'crates/openusage-storage/': 'openusage-storage',
            'crates/openusage-codex/': 'openusage-codex',
            'crates/openusage-import/': 'openusage-import',
            'crates/openusage-locallogs/': 'openusage-locallogs',
            'crates/openusage-keys/': 'openusage-keys',
            'crates/openusage-cli/': 'openusage-cli',
            'crates/openusage-board/': 'openusage-board',
            'crates/openusage-sync/': 'openusage-sync',
            'desktop/src-tauri/': 'openusage-desktop'}
SIGNALS = {'permission': r'permission denied|operation not permitted',
           'missing_dependency': r'not found|no such file|cannot find',
           'failed': r'\bFAILED\b|\bFAIL\b',
           'timeout': r'timed out|timeout',
           'connection': r'connection refused|ENOTFOUND|EAI_AGAIN'}


def tool_home(root):
    # Git worktrees have no private tools, so they use the main checkout's pinned compiler and caches.
    if (root / '.tools/rust').exists() or not (root / '.git').is_file():
        return root
    main = Path(git(root, 'rev-parse', '--path-format=absolute', '--git-common-dir').strip()).parent
    return main if (main / '.tools/rust').is_dir() else root


def environment(root):
    env = os.environ.copy()
    root = tool_home(root)
    if any(storage.linked(root / path) for path in ('.tools', '.tools/build-target', '.tools/cargo-home')):
        raise ValueError('Shared build directories must not be links')
    local = root / '.tools/rust/install/bin'
    if (local / ('cargo.exe' if os.name == 'nt' else 'cargo')).is_file():
        env['PATH'] = str(local) + os.pathsep + env.get('PATH', '')
    env.update(CARGO_TARGET_DIR=str(root / '.tools/build-target'),
               CARGO_HOME=str(root / '.tools/cargo-home'),
               CARGO_INCREMENTAL='0')
    # One compiler job can need over 1 GB, so the default stays far below the processor count.
    env.setdefault('CARGO_BUILD_JOBS', str(min(4, os.cpu_count() or 1)))
    env.setdefault('CARGO_TERM_PROGRESS_WHEN', 'never')
    rustflags = env.get('RUSTFLAGS', '').strip()
    if (sys.platform.startswith('linux')
            and shutil.which('ld.lld', path=env.get('PATH'))
            and '-fuse-ld=' not in rustflags
            and not env.get('CARGO_ENCODED_RUSTFLAGS')):
        env['RUSTFLAGS'] = f'{rustflags} -C link-arg=-fuse-ld=lld'.strip()
    browsers = root / '.tools/playwright-runtime/browsers'
    if browsers.is_dir() and 'PLAYWRIGHT_BROWSERS_PATH' not in env:
        if storage.linked(browsers.parent) or storage.linked(browsers):
            raise ValueError('The project browser runtime must not be a link')
        env['PLAYWRIGHT_BROWSERS_PATH'] = str(browsers)
    return env


def git(root, *args):
    result = subprocess.run(['git', *args], cwd=root, capture_output=True,
                            timeout=15, check=False)
    if result.returncode:
        raise ValueError('Git check failed; check the selected reference and repository')
    return result.stdout.decode('utf-8', errors='strict')


def refresh_sources(root, main):
    # Worktrees share one Cargo target, and Cargo compares file times only. New times make it rebuild
    # this tree. An unchanged vendor/ keeps the marker's time, because new times there rebuild GTK and Tauri.
    vendor_marker = None
    dirty = bool(git(root, 'status', '--porcelain', '--', 'vendor').strip())
    try:
        vendor = git(root, 'rev-parse', '--verify', 'HEAD:vendor').strip()
    except ValueError:
        vendor = ''
    if vendor or dirty:
        target = main / '.tools/build-target'
        target.mkdir(parents=True, exist_ok=True)
        record = target / '.vendor-tree'
        if storage.linked(record):
            raise ValueError('Shared vendor marker must not be a link')
        current = record.read_text(encoding='utf-8').strip() if record.is_file() else None
        expected = f'{vendor}:dirty' if dirty else vendor
        if dirty or current != expected:
            record.write_text(expected + '\n', encoding='utf-8')
        st = record.stat()
        vendor_marker = (st.st_atime_ns, st.st_mtime_ns)
    for path in git(root, 'ls-files', '-z').split('\0'):
        if path and (root / path).is_file() and not (root / path).is_symlink():
            if path.startswith('vendor/') and vendor_marker is not None:
                os.utime(root / path, ns=vendor_marker)
            else:
                os.utime(root / path, None)


def doctor(root):
    env = environment(root)
    tools = {}
    manifest = json.loads((root / 'package.json').read_text())
    expected = manifest['engines']['node']
    expected_bun = manifest['packageManager'].removeprefix('bun@')
    for name, args in {'git': ['--version'], 'node': ['--version'], 'bun': ['--version'],
                       'cargo': ['--version'], 'rustc': ['--version'],
                       'pkg-config': ['--version']}.items():
        executable = shutil.which(name, path=env.get('PATH'))
        version = None
        if executable:
            try:
                result = subprocess.run([executable, *args], cwd=root, env=env,
                                        capture_output=True, timeout=5)
                match = re.search(rb'\d+\.\d+(?:\.\d+)?', result.stdout[:4096])
                version = match.group().decode() if result.returncode == 0 and match else None
            except (OSError, subprocess.TimeoutExpired):
                pass
        tools[name] = {'available': bool(version), 'version': version}
    native = {}
    if sys.platform.startswith('linux'):
        for package in ('webkit2gtk-4.1', 'gtk+-3.0', 'librsvg-2.0'):
            try:
                check = subprocess.run(['pkg-config', '--exists', package], cwd=root,
                                       env=env, capture_output=True, timeout=5)
                native[package] = check.returncode == 0
            except (OSError, subprocess.TimeoutExpired):
                native[package] = False
    hooks = subprocess.run(['git', 'config', '--get', 'core.hooksPath'], cwd=root,
                           capture_output=True, timeout=5)
    return {'platform': platform.system(), 'python': platform.python_version(),
            'tools': tools, 'expectedNode': expected,
            'nodeMatches': tools['node']['version'] == expected,
            'expectedBun': expected_bun, 'bunMatches': tools['bun']['version'] == expected_bun,
            'nodeDependencies': (root / 'node_modules/typescript').is_dir(),
            'nativeLinuxPackages': native,
            'displayConfigured': bool(env.get('DISPLAY') or env.get('WAYLAND_DISPLAY')),
            'desktopBusConfigured': bool(env.get('DBUS_SESSION_BUS_ADDRESS')),
            'sharedCargoTarget': '.tools/build-target',
            'duplicateRootTarget': (root / 'target').exists(),
            'hooksConfigured': hooks.returncode == 0 and hooks.stdout.strip() == b'.githooks',
            'scope': 'Dependency diagnostics only; no install, provider execution or credential access'}


def changed_paths(root, base=None, staged=False):
    revision = []
    if base:
        revision = [git(root, 'rev-parse', '--verify', base + '^{commit}').strip()]
    args = ['diff', '--name-only', '--no-renames', '-z', *(revision or (['--cached'] if staged else ['HEAD'])), '--']
    paths = git(root, *args).split('\0')
    if not staged:
        paths += git(root, 'ls-files', '--others', '--exclude-standard', '-z').split('\0')
    return sorted(set(path for path in paths if path))


DEPENDENCY_FILES = ('Cargo.toml', 'Cargo.lock', 'package.json', 'bun.lock', 'bunfig.toml', 'tests/native/backup-verifier/Cargo.toml',
                    'tests/native/backup-verifier/Cargo.lock', 'scripts/dependency-policy.py') + tuple(
                        prefix + 'Cargo.toml' for prefix in PACKAGES)


def desktop_checks(build_assets=True):
    assets = [{'id': 'desktop_assets', 'argv': ['bun', 'run', 'build']}] if build_assets else []
    return assets + [
        {'id': 'desktop_build', 'argv': ['cargo', 'build', '--locked', '-p', 'openusage-desktop', '--features', 'native-test']},
        {'id': 'desktop_launch', 'argv': ['xvfb-run', '-a', 'node', 'tests/native/smoke.mjs']},
        {'id': 'desktop_storage', 'argv': ['xvfb-run', '-a', 'node', 'tests/native/persistence.mjs']},
    ]


def plan(paths, renderer_tests=(), milestone=False):
    commands = [{'id': 'whitespace', 'argv': ['git', 'diff', '--check']}]
    gates = []
    tooling = any(p.startswith(('scripts/', 'tests/tools/')) for p in paths)
    if tooling:
        commands.append({'id': 'python_tools', 'argv': [sys.executable, '-m', 'unittest', 'discover', '-s', 'tests/tools', '-p', 'test_*.py']})
    if any(p in DEPENDENCY_FILES for p in paths):
        commands.append({'id': 'dependency_policy', 'argv': [sys.executable, 'scripts/dependency-policy.py']})
    if any(p in ('scripts/git-safety.mjs', 'tests/tools/git-safety.test.mjs') for p in paths):
        commands.append({'id': 'git_safety', 'argv': ['node', '--test', 'tests/tools/git-safety.test.mjs']})
    if any(p.startswith(('tests/', 'crates/openusage-storage/src/', 'packaging/')) or '/provider-sources/' in p for p in paths):
        commands.append({'id': 'test_hygiene', 'argv': ['node', '--test', 'tests/tools/test-hygiene.test.mjs', 'tests/tools/native-driver-stop.test.mjs']})
    if any(p.startswith('website/leaderboard/') and not p.endswith('.md') for p in paths):
        commands.append({'id': 'leaderboard_tests', 'argv': ['bun', 'run', 'test:leaderboard']})
        gates.append('Leaderboard tests use a local D1 stand-in; hosted D1 and deployment remain separate')
    private_sync = any(p.startswith('website/private-sync/') and not p.endswith('.md') for p in paths)
    web_app = private_sync or any(p.startswith('apps/web/') and not p.endswith('.md') for p in paths)
    if web_app:
        commands.append({'id': 'web_build', 'argv': ['bun', 'run', 'build:web']})
    if private_sync:
        commands.append({'id': 'web_service_tests', 'argv': ['node', '--test', 'website/private-sync/test/*.test.mjs']})
        gates.append('Private sync tests use local SQLite; hosted Durable Objects and deployment remain separate')
    if web_app:
        commands.append({'id': 'web_browser', 'argv': ['bun', 'run', 'test:web']})
    shared_renderer = any(p in ('package.json', 'bun.lock', 'bunfig.toml', 'playwright.config.ts', 'tsconfig.json') for p in paths)
    renderer = shared_renderer or any(p.startswith(('desktop/src/', 'tests/renderer/', 'tests/contract/')) for p in paths)
    selected = set(renderer_tests)
    if not selected and not milestone:
        for path in paths:
            if path.startswith('desktop/src/quota-compare.'):
                selected.update(('tests/renderer/multi-provider-accounts.spec.ts', 'tests/renderer/workspace-design.spec.ts'))
            elif path.startswith('desktop/src/accounts/'):
                selected.update(('tests/renderer/accounts.spec.ts', 'tests/renderer/multi-provider-accounts.spec.ts'))
            elif path.startswith(('desktop/src/local-logs.', 'desktop/src/local-usage.', 'desktop/src/quota-history.')):
                selected.add('tests/renderer/' + Path(path).stem + '.spec.ts')
    selected = sorted(selected)
    if renderer:
        if milestone:
            commands.append({'id': 'renderer_milestone', 'argv': ['bun', 'run', 'check:renderer']})
        else:
            commands.append({'id': 'renderer_build', 'argv': ['bun', 'run', 'build']})
            if selected:
                commands.append({'id': 'renderer_targeted', 'argv': ['bun', 'run', 'test:renderer', *selected]})
            if shared_renderer:
                gates.append('Shared renderer configuration/dependencies require milestone regression before integration')
    packages = sorted({name for prefix, name in PACKAGES.items() if any(p.startswith(prefix) and not p.endswith('.md') for p in paths)})
    workspace = any(p in ('Cargo.toml', 'Cargo.lock', 'rust-toolchain.toml') or p.startswith('.cargo/') for p in paths)
    if not (workspace or milestone or renderer_tests or packages) and renderer and sys.platform == 'linux':
        commands += desktop_checks(build_assets=False)
    elif packages == ['openusage-desktop'] and not (workspace or milestone) and sys.platform == 'linux':
        commands.append({'id': 'rust_format', 'argv': ['cargo', 'fmt', '--all', '--check']})
        commands += desktop_checks(build_assets=not renderer)
        gates.append('Run --milestone and affected native security checks before integration')
    elif packages or workspace:
        scope = ['--workspace'] if milestone or workspace else [arg for p in packages for arg in ('-p', p)]
        commands += [{'id': 'rust_format', 'argv': ['cargo', 'fmt', '--all', '--check']},
                     {'id': 'rust_tests', 'argv': ['cargo', 'test', '--locked', *scope]},
                     {'id': 'rust_clippy', 'argv': ['cargo', 'clippy', '--locked', *scope, '--all-targets', '--', '-D', 'warnings']}]
        gates.append('Run changed native acceptance journeys against the current build; include security/restore gates for affected boundaries')
    if any(p.startswith('tests/native/backup-verifier/') and p.endswith(('.rs', '.toml', '.lock')) for p in paths):
        commands.append({'id': 'native_oracle_tests', 'argv': ['cargo', 'test', '--locked', '--manifest-path', 'tests/native/backup-verifier/Cargo.toml']})
    for path in paths:
        if path.startswith('tests/native/') and path.endswith('.mjs'):
            commands.append({'id': 'native_syntax', 'argv': ['node', '--check', path]})
    if any(p.startswith('tests/native/') for p in paths):
        gates.append('Native harness changes require their actual native journey; syntax checks do not qualify acceptance')
    if any(p.startswith('.github/') for p in paths):
        gates.append('Hosted CI execution remains separate from local checks')
    if any(p.startswith('scripts/') and p not in ('scripts/engineering.py', 'scripts/storage.py', 'scripts/git-safety.mjs') for p in paths):
        gates.append('Other tool changes require their own relevant behavioral checks')
    known = ('.github/', 'docs/', 'scripts/', 'tests/', 'desktop/', 'apps/web/', 'website/leaderboard/', 'website/private-sync/', *PACKAGES)
    unknown = [p for p in paths if not p.startswith(known) and not p.endswith('.md') and p not in
               ('.gitignore', 'Cargo.toml', 'Cargo.lock', 'package.json', 'bun.lock', 'bunfig.toml', 'tsconfig.json', 'playwright.config.ts')]
    if unknown:
        gates.append('Unclassified changes require an explicit verification decision')
    return {'changedFiles': len(paths), 'commands': commands, 'manualGates': gates,
            'scope': 'Change-based suggestions, not proof of SRS/native acceptance'}


def stop_process(process):
    if os.name == 'nt':
        taskkill = Path(os.environ.get('SystemRoot', r'C:\Windows')) / 'System32/taskkill.exe'
        subprocess.run([str(taskkill), '/PID', str(process.pid), '/T', '/F'],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=5)
    else:
        # macOS reports EPERM for a group whose leader is already a zombie,
        # yet still signals the other members, so keep going.
        try:
            os.killpg(process.pid, signal.SIGTERM)
            process.wait(timeout=2)
        except subprocess.TimeoutExpired:
            pass
        except ProcessLookupError:
            return
        except PermissionError:
            pass
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except (ProcessLookupError, PermissionError):
            pass
    process.wait(timeout=5)


@contextmanager
def verification_signals():
    interruption = {'signal': None}
    previous = {}

    def record_signal(signum, _frame):
        if interruption['signal'] is None:
            interruption['signal'] = signum

    try:
        for signum in (signal.SIGINT, signal.SIGTERM):
            previous[signum] = signal.signal(signum, record_signal)
        yield interruption
    finally:
        for signum, handler in previous.items():
            signal.signal(signum, handler)


def execute(argv, root, env, timeout, interruption=None):
    """Drain output without retaining message text; keep fixed diagnostic counters."""
    if interruption is not None and interruption['signal'] is not None:
        return {'status': 'interrupted', 'signal': interruption['signal'], 'elapsedSeconds': 0}
    executable = shutil.which(argv[0], path=env.get('PATH'))
    if not executable:
        return {'status': 'missing_dependency', 'elapsedSeconds': 0}
    started = time.monotonic()
    counts = Counter()
    flags = {'creationflags': subprocess.CREATE_NEW_PROCESS_GROUP} if os.name == 'nt' else {'start_new_session': True}
    process = subprocess.Popen([executable, *argv[1:]], cwd=root, env=env,
                               stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                               stderr=subprocess.STDOUT, **flags)
    def drain():
        tail = ''
        for chunk in iter(lambda: process.stdout.read(65536), b''):
            counts['outputBytes'] += len(chunk)
            text = tail + chunk.decode('utf-8', errors='replace')
            for name, pattern in SIGNALS.items():
                counts[name] += sum(match.end() > len(tail) for match in re.finditer(pattern, text, re.I))
            tail = text[-128:]
    reader = threading.Thread(target=drain, daemon=True)
    reader.start()
    status = 'passed'
    try:
        while True:
            if interruption is not None and interruption['signal'] is not None:
                status = 'interrupted'
                stop_process(process)
                break
            remaining = timeout - (time.monotonic() - started)
            if remaining <= 0:
                raise subprocess.TimeoutExpired(argv, timeout)
            try:
                process.wait(timeout=min(remaining, .1) if interruption is not None else remaining)
            except subprocess.TimeoutExpired:
                if interruption is not None:
                    continue
                raise
            if process.returncode:
                status = 'failed'
            break
    except subprocess.TimeoutExpired:
        status = 'timeout'
        stop_process(process)
    except BaseException:
        stop_process(process)
        raise
    finally:
        reader.join(timeout=1)
        if reader.is_alive():
            stop_process(process)
            reader.join(timeout=2)
    if reader.is_alive():
        raise RuntimeError('Child output did not close after bounded process cleanup')
    process.stdout.close()
    result = {'status': status, 'exitCode': process.returncode,
              'elapsedSeconds': round(time.monotonic() - started, 3), **counts}
    if status == 'interrupted':
        result['signal'] = interruption['signal']
    return result


def save_checks(directory, result):
    pending = directory / '.checks.pending'
    pending.write_text(json.dumps(result, indent=2), encoding='utf-8')
    os.replace(pending, directory / 'checks.log')


def verify(root, args):
    paths = changed_paths(root, args.base, args.staged)
    for path in args.renderer_test:
        if not re.fullmatch(r'tests/renderer/[\w-]+\.spec\.ts', path) or not (root / path).is_file() or any(
                storage.linked(p) for p in (root / 'tests', root / 'tests/renderer', root / path)):
            raise ValueError('Select an existing regular renderer spec inside tests/renderer')
    if getattr(args, 'desktop', False):
        if sys.platform != 'linux' or args.milestone or args.renderer_test:
            raise ValueError('Use --desktop on Linux separately from --milestone and --renderer-test')
        result = plan([])
        result.update(changedFiles=len(paths), scope='Linux desktop launch and persistence only')
        result['commands'] += desktop_checks()
    else:
        result = plan(paths, args.renderer_test, args.milestone)
    # A deleted journey still keeps its native gate, but has no file to syntax-check.
    result['commands'] = [c for c in result['commands'] if c['id'] != 'native_syntax' or (root / c['argv'][-1]).is_file()]
    if args.base:
        result['commands'][0]['argv'].append(git(root, 'rev-parse', '--verify', args.base + '^{commit}').strip())
    elif args.staged:
        result['commands'][0]['argv'].append('--cached')
    else:
        result['commands'][0]['argv'].append('HEAD')
    ignored = git(root, 'ls-files', '-ci', '--exclude-standard', '-z')
    result['trackedIgnoredFiles'] = len([p for p in ignored.split('\0') if p])
    if result['trackedIgnoredFiles']:
        raise ValueError('Tracked ignored artifacts require review before verification')
    if not args.run:
        return dict(result, status='plan_only')
    env = environment(root)
    tools = tool_home(root)
    if (tools / '.git/worktrees').is_dir():
        refresh_sources(root, tools)
    deadline = time.monotonic() + args.timeout
    with verification_signals() as interruption, storage.diagnostic_run(
            root, 'engineering', count=3, max_bytes=16 * 1024**2) as directory:
        result['logDirectory'] = str(directory.relative_to(root))
        steps = []
        result.update(results=steps, status='running')
        save_checks(directory, result)
        for command in result['commands']:
            if interruption['signal'] is not None:
                break
            result['activeCommand'] = command['id']
            save_checks(directory, result)
            remaining = deadline - time.monotonic()
            step_env = env
            if command['id'] in ('desktop_launch', 'desktop_storage'):
                step_env = dict(env, OPENUSAGE_NATIVE_BINARY=str(tools / '.tools/build-target/debug/openusage-desktop'),
                                OPENUSAGE_NATIVE_SOURCE_ROOT=str(root),
                                OPENUSAGE_NATIVE_EVIDENCE=str(directory / command['id']))
                for key, path in [('TAURI_DRIVER', 'native-tools/bin/tauri-driver'),
                                  ('OPENUSAGE_SECRET_SERVICE_SDK', 'secret-service-sdk')]:
                    local = tools / '.tools' / path
                    if local.exists():
                        step_env.setdefault(key, str(local))
            outcome = execute(command['argv'], root, step_env, remaining, interruption) if remaining > 0 else {'status': 'timeout', 'elapsedSeconds': 0}
            steps.append({'id': command['id'], **outcome})
            del result['activeCommand']
            save_checks(directory, result)
            if outcome['status'] != 'passed':
                break
        result['status'] = 'checks_passed' if len(steps) == len(result['commands']) and all(s['status'] == 'passed' for s in steps) else 'failed'
        if interruption['signal'] is not None:
            result.update(status='interrupted', signal=interruption['signal'])
        save_checks(directory, result)
    return result


def trace(path):
    # Only an explicitly supplied regular trace is read. Never discover credential homes.
    path = Path(os.path.abspath(path))
    if path.suffix != '.jsonl' or any(storage.linked(p) for p in (path, *path.parents)):
        raise ValueError('Use an explicit regular JSONL trace without linked ancestors')
    flags = os.O_RDONLY | getattr(os, 'O_NOFOLLOW', 0) | getattr(os, 'O_NONBLOCK', 0)
    descriptor = os.open(path, flags)
    if not stat.S_ISREG(os.fstat(descriptor).st_mode):
        os.close(descriptor)
        raise ValueError('Trace must be a regular file')
    counts, categories, seen = Counter(), Counter(), set()
    tokens = {}
    start = end = None
    owner = None
    inherited = False
    started = time.monotonic()
    patterns = {'build': r'cargo\s+build|(?:npm|bun)\s+run\s+build',
                'broad_tests': r'(?:npm|bun)\s+run\s+check:renderer|cargo\s+test\s+--workspace',
                'agent_spawn': r'spawn_agent', 'wait': r'write_stdin|wait_agent|functions.wait'}
    size = os.fstat(descriptor).st_size
    if size > 1024**3:
        os.close(descriptor)
        raise ValueError('Trace exceeds the 1 GiB safety limit')
    with os.fdopen(descriptor, 'rb') as source:
        remaining = size
        while remaining > 0:
            if time.monotonic() - started > 120:
                raise ValueError('Trace analysis reached its two-minute deadline')
            line = source.readline(min(MAX_LINE + 1, remaining))
            remaining -= len(line)

            if not line:
                break
            if len(line) > MAX_LINE:
                raise ValueError('Trace record exceeds the 16 MiB safety limit')
            counts['records'] += 1
            try:
                value = json.loads(line)
            except (ValueError, UnicodeDecodeError, RecursionError):
                counts['malformedRecords'] += 1
                continue
            if not isinstance(value, dict) or not isinstance(value.get('payload'), dict):
                continue
            payload = value['payload']
            if value.get('type') == 'session_meta' and isinstance(payload.get('id'), str):
                if owner is None:
                    owner = payload['id']
                elif payload['id'] != owner:
                    inherited = True
            timestamp = value.get('timestamp')
            if isinstance(timestamp, str):
                try:
                    parsed = datetime.fromisoformat(timestamp.replace('Z', '+00:00'))
                    if parsed.tzinfo:
                        start = parsed if start is None else min(start, parsed)
                        end = parsed if end is None else max(end, parsed)
                except ValueError:
                    pass
            kind = payload.get('type')
            if kind in ('function_call', 'custom_tool_call') and value.get('type') == 'response_item':
                counts['toolCalls'] += 1
                name = str(payload.get('name', ''))
                counts['agentSpawns'] += name.endswith('spawn_agent')
                counts['agentFollowups'] += name.endswith('followup_task')
                arguments = payload.get('arguments', payload.get('input', ''))
                text = name + json.dumps(arguments, sort_keys=True)
                digest = hashlib.sha256(text.encode()).digest()
                if digest in seen:
                    counts['repeatedExactCalls'] += 1
                seen.add(digest)
                for category, pattern in patterns.items():
                    categories[category] += bool(re.search(pattern, text))
                categories['native'] += 'tests/native/' in text and '.mjs' in text
                categories['documentation_read'] += bool(re.search(r'\b(?:cat|sed|rg)\b', text)) and any(
                    'docs/' + name in text for name in ('SRS', 'implementation-status', 'acceptance-traceability'))
            if kind in ('function_call_output', 'custom_tool_call_output') and value.get('type') == 'response_item':
                output = json.dumps(payload.get('output', ''))
                counts['toolOutputBytes'] += len(output.encode())
                counts['failureSignalOutputs'] += bool(re.search(r'exit_code[\\"\s:]+[1-9]|exited with code [1-9]|Tool execution failed|socket failed 1|model is at capacity', output, re.I))
            info = payload.get('info')
            usage = None
            if value.get('type') == 'token_usage_record' and (owner is None or payload.get('thread_id') == owner):
                usage = payload.get('thread_token_usage')
            elif not inherited and kind == 'token_count' and isinstance(info, dict):
                usage = info.get('total_token_usage')
            if isinstance(usage, dict):
                for field in ('input_tokens', 'cached_input_tokens', 'output_tokens', 'total_tokens'):
                    number = usage.get(field)
                    if type(number) is int and number >= 0:
                        tokens[field] = max(tokens.get(field, 0), number)
    return {'metrics': dict(counts), 'heuristicCallCategories': dict(categories),
            'containsInheritedHistory': inherited,
            'reportedTokenHighWatermark': tokens or None,
            'elapsedSpanSeconds': (end - start).total_seconds() if start and end else None,
            'analysisSeconds': round(time.monotonic() - started, 3),
            'scope': 'Stored records from one trace, possibly including replayed parent calls. Repeats/error signals are indicators, not proof of waste or agent actions. Token snapshots are owner-scoped maxima where IDs exist, never summed or treated as billing. No messages, paths, arguments or tool output retained.'}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    commands.add_parser('doctor')
    native = commands.add_parser('native', help='Build the desktop together with its provisioned companions')
    native.add_argument('--release', action='store_true')
    check = commands.add_parser('verify')
    selection = check.add_mutually_exclusive_group()
    selection.add_argument('--base')
    selection.add_argument('--staged', action='store_true')
    check.add_argument('--renderer-test', action='append', default=[])
    check.add_argument('--desktop', action='store_true', help='Only build and exercise the Linux Tauri application')
    check.add_argument('--milestone', action='store_true')
    check.add_argument('--run', action='store_true')
    check.add_argument('--timeout', type=int, default=2400)
    audit = commands.add_parser('trace')
    audit.add_argument('path', type=Path)
    args = parser.parse_args()
    started = time.monotonic()
    try:
        if args.command == 'trace':
            result = trace(args.path)
        else:
            root = storage.workspace(ROOT)
            if args.command == 'native':
                env = environment(root)
                if sys.platform == 'linux' and platform.machine() == 'x86_64':
                    tauri = root / 'desktop/src-tauri'
                    config = (tauri / 'tauri.companion.conf.json').read_text()
                    for name in json.loads(config)['bundle']['externalBin']:
                        binary = tauri / (name + '-x86_64-unknown-linux-gnu')
                        if not binary.is_file() or binary.is_symlink():
                            raise ValueError('Run bun run prepare:ccusage and bun run prepare:companion before building')
                    env['TAURI_CONFIG'] = config
                command = ['cargo', 'build' if args.release else 'run', '--locked', '-p', 'openusage-desktop']
                if args.release:
                    command.append('--release')
                os.execvpe('cargo', command, env)
            if args.command == 'doctor':
                result = doctor(root)
            else:
                if not 1 <= args.timeout <= 3600:
                    raise ValueError('Use a total verification timeout from 1 to 3600 seconds')
                result = verify(root, args)
        result['elapsedSeconds'] = round(time.monotonic() - started, 3)
        print(json.dumps(result, sort_keys=True))
        if result.get('status') == 'interrupted':
            return 128 + result['signal']
        return 1 if result.get('status') == 'failed' else 0
    except (OSError, ValueError, RuntimeError, subprocess.TimeoutExpired) as error:
        # Exception text can contain private paths, arguments or child output.
        reason = str(error) if type(error) is ValueError else 'Check repository, dependencies and file safety; no raw error retained'
        print(json.dumps({'status': 'error', 'reason': reason}))
        return 2


if __name__ == '__main__':
    raise SystemExit(main())
