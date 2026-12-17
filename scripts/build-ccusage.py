#!/usr/bin/env python3
"""Build OpenUsage's patched ccusage scanner from the pinned upstream commit.

The pin in packaging/ccusage-build.json names the upstream commit and tree,
the pricing input, the patches in order, and the expected executable digest
for each target. The script checks every input before the build and the
executable after it. It never runs the built scanner.
"""

import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
from urllib.parse import urlsplit
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
PIN = ROOT / 'packaging/ccusage-build.json'
CHUNK_BYTES = 1024 * 1024
TARGETS = ('x86_64-unknown-linux-gnu', 'aarch64-apple-darwin', 'x86_64-apple-darwin',
           'x86_64-pc-windows-msvc')


def digest(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def run(argv, cwd, timeout, env=None):
    subprocess.run(argv, cwd=cwd, env=env, check=True, timeout=timeout,
                   stdin=subprocess.DEVNULL)


def output(argv, cwd):
    return subprocess.check_output(argv, cwd=cwd, text=True, timeout=30,
                                   stdin=subprocess.DEVNULL).strip()


def fetch_pricing(pin, destination, cached):
    if cached is not None:
        shutil.copyfile(cached, destination)
    else:
        url = urlsplit(pin['url'])
        if url.scheme != 'https' or url.netloc != 'raw.githubusercontent.com':
            raise ValueError('Pricing must come from its pinned HTTPS source.')
        count = 0
        deadline = time.monotonic() + 120
        with urlopen(pin['url'], timeout=15) as response, destination.open('wb') as stream:
            while chunk := response.read(CHUNK_BYTES):
                count += len(chunk)
                if count > pin['bytes'] or time.monotonic() > deadline:
                    raise ValueError('Pricing exceeds its pinned size or read deadline.')
                stream.write(chunk)
    if destination.stat().st_size != pin['bytes'] or digest(destination) != pin['sha256']:
        raise ValueError('Pricing does not match its pin.')


def checkout(pin, source, cached):
    git = shutil.which('git')
    if git is None:
        raise ValueError('Git is required.')
    source.mkdir()
    run([git, 'init', '--quiet'], source, 30)
    remote = str(Path(cached).resolve()) if cached is not None else pin['repository']
    if cached is None and urlsplit(remote).scheme != 'https':
        raise ValueError('The upstream repository must use HTTPS.')
    run([git, 'fetch', '--quiet', '--depth', '1', remote, pin['commit']], source, 300)
    run([git, '-c', 'advice.detachedHead=false', 'checkout', '--quiet', 'FETCH_HEAD'], source, 60)
    if output([git, 'rev-parse', 'HEAD'], source) != pin['commit']:
        raise ValueError('The upstream commit does not match its pin.')
    if output([git, 'rev-parse', 'HEAD^{tree}'], source) != pin['tree']:
        raise ValueError('The upstream tree does not match its pin.')
    for patch in pin['patches']:
        path = ROOT / patch['path']
        if digest(path) != patch['sha256']:
            raise ValueError(f"{patch['path']} does not match its pin.")
        run([git, 'apply', '--whitespace=nowarn', str(path)], source, 60)
    return git


def main():
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--target', choices=TARGETS, required=True)
    parser.add_argument('--out', type=Path, required=True,
                        help='New file for the staged executable.')
    parser.add_argument('--work-dir', type=Path, help='Parent for the private build folder.')
    parser.add_argument('--source-repo', type=Path, help='Local clone that holds the pinned commit.')
    parser.add_argument('--pricing-file', type=Path, help='Local copy of the pinned pricing input.')
    parser.add_argument('--allow-unpinned', action='store_true',
                        help='Print the digest of a target that has no pinned executable yet.')
    args = parser.parse_args()

    try:
        if args.out.exists() or args.out.is_symlink():
            raise ValueError('The output file must be new.')
        pin = json.loads(PIN.read_text(encoding='utf-8'))
        expected = pin['executables'].get(args.target)
        if expected is None and not args.allow_unpinned:
            raise ValueError(f'{args.target} has no pinned executable. Use --allow-unpinned to measure one.')
        rustup = shutil.which('rustup')
        if rustup is None:
            raise ValueError('rustup is required for the pinned toolchain.')
        work_parent = args.work_dir or args.out.absolute().parent
        with tempfile.TemporaryDirectory(prefix='openusage-ccusage-build-', dir=work_parent) as work:
            work = Path(work)
            source = work / 'source'
            target_dir = work / 'target'
            pricing = work / 'pricing.json'
            fetch_pricing(pin['pricing'], pricing, args.pricing_file)
            checkout(pin, source, args.source_repo)
            cargo_home = Path(os.environ.get('CARGO_HOME', Path.home() / '.cargo')).resolve()
            env = dict(os.environ)
            env.update({
                'CCUSAGE_VERSION': pin['version'],
                'CCUSAGE_PRICING_JSON_PATH': str(pricing),
                'CARGO_TARGET_DIR': str(target_dir),
                'CARGO_INCREMENTAL': '0',
                # Equal paths in the executable keep builds in different folders identical.
                'RUSTFLAGS': f'--remap-path-prefix={source}=/ccusage '
                             f'--remap-path-prefix={cargo_home}=/cargo',
            })
            env.pop('RUSTC', None)
            env.pop('RUSTUP_TOOLCHAIN', None)
            # A missing pinned toolchain is installed from the official channel.
            run([rustup, 'toolchain', 'install', pin['toolchain'], '--profile', 'minimal',
                 '--no-self-update'], source, 900, env)
            run([rustup, 'run', pin['toolchain'], 'cargo', 'build', '--release', '--locked',
                 '--manifest-path', 'rust/Cargo.toml', '-p', 'ccusage', '--target', args.target],
                source, 3600, env)
            suffix = '.exe' if args.target.endswith('-windows-msvc') else ''
            built = target_dir / args.target / 'release' / f'ccusage{suffix}'
            measured = {'sha256': digest(built), 'bytes': built.stat().st_size}
            if expected is not None and measured != expected:
                raise ValueError(f'The built executable {measured} does not match its pin {expected}.')
            staged = args.out.with_name(args.out.name + '.partial')
            shutil.copyfile(built, staged)
            staged.chmod(0o755)
            staged.rename(args.out)
    except (KeyError, OSError, ValueError, subprocess.SubprocessError) as error:
        parser.exit(1, f'{error}\n')

    print(json.dumps({'target': args.target, 'version': pin['version'], **measured}))


if __name__ == '__main__':
    sys.exit(main())
