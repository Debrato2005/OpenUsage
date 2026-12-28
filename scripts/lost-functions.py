#!/usr/bin/env python3
"""Fails when the desktop screens of HEAD no longer use something that BASE used.

Usage: lost-functions.py BASE HEAD [--exceptions-ref REF]

Compares the backend commands that the screens call and the contract fields that they read.
An exception needs a line in scripts/removed-functions.txt on BASE, never on HEAD, so that
the author of a change cannot excuse it: NAME = a desktop/src path of HEAD that has the
function now, or the ID of the owner's decision (SC-000 or DR-00).
"""
import argparse
import re
import subprocess
import sys

SCREENS, CONTRACTS, EXCEPTIONS = 'desktop/src', 'desktop/src/contracts.ts', 'scripts/removed-functions.txt'
CODE = ('.ts', '.tsx', '.js')


def git(*args, missing=None):
    done = subprocess.run(['git', *args], capture_output=True, text=True)
    if done.returncode and missing is None:
        sys.exit(f'git {args[0]} failed: {done.stderr.strip()}')
    return done.stdout if not done.returncode else missing


def screens(ref):
    paths = [p for p in git('ls-tree', '-r', '--name-only', ref, SCREENS).splitlines() if p.endswith(CODE) and p != CONTRACTS]
    if not paths:
        sys.exit(f'{ref} has no screens in {SCREENS}')
    return {p: set(re.findall(r'\w+', git('show', f'{ref}:{p}'))) for p in paths}


def contract(ref):
    source = git('show', f'{ref}:{CONTRACTS}')
    commands = set(re.findall(r'^\s+([a-z]+(?:_[a-z0-9]+)+): \{ args:', source, re.M))
    bodies = re.findall(r'^(?:export )?(?:type|interface) \w+(.*?)(?=^[^\s|}]|\Z)', source, re.M | re.S)
    fields = {f for body in bodies for f in re.findall(r'\b([a-z][A-Za-z0-9]{3,})\??:', body)}
    if len(commands) < 20 or len(fields) < 50:
        sys.exit(f'{ref}: found {len(commands)} commands and {len(fields)} fields in {CONTRACTS}. Its layout changed, so update this check.')
    return commands, fields


def users(files, name):
    return [p for p, words in files.items() if name in words]


def exceptions(ref, head):
    known = {}
    for line in git('show', f'{ref}:{EXCEPTIONS}', missing='').splitlines():
        if not line.strip() or line.startswith('#'):
            continue
        name, _, reason = (part.strip() for part in line.partition('='))
        if re.fullmatch(r'(?:SC-\d{3}|DR-\d{2})\b.*', reason):
            known[name] = reason
        elif reason.startswith(f'{SCREENS}/') and git('cat-file', '-e', f'{head}:{reason.split()[0]}', missing=False) is not False:
            known[name] = reason
    return known


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('base')
    parser.add_argument('head')
    parser.add_argument('--exceptions-ref')
    args = parser.parse_args()
    before, after = screens(args.base), screens(args.head)
    commands, fields = contract(args.base)
    known = exceptions(args.exceptions_ref or args.base, args.head)
    lost = []
    for kind, names in (('command', commands), ('field', fields)):
        for name in sorted(names):
            old = users(before, name)
            if old and not users(after, name) and name not in known:
                lost.append((kind, name, old))
    for kind, name, old in lost:
        print(f'LOST {kind} {name}: was in {", ".join(p.removeprefix(SCREENS + "/") for p in old)}')
    print(f'{len(commands)} commands and {len(fields)} fields checked, {len(known)} exceptions, {len(lost)} lost.')
    return 1 if lost else 0


if __name__ == '__main__':
    sys.exit(main())
