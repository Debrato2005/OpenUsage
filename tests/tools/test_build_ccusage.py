"""Check the shipped ccusage build pin without building or running the scanner."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]
PIN = ROOT / 'packaging/ccusage-build.json'
SCRIPT = ROOT / 'scripts/build-ccusage.py'


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


class BuildCcusagePinTests(unittest.TestCase):
    def setUp(self):
        self.pin = json.loads(PIN.read_text())

    def test_pin_names_exact_inputs(self):
        self.assertRegex(self.pin['commit'], r'^[0-9a-f]{40}$')
        self.assertRegex(self.pin['tree'], r'^[0-9a-f]{40}$')
        self.assertTrue(self.pin['repository'].startswith('https://github.com/'))
        self.assertTrue(self.pin['pricing']['url'].startswith('https://raw.githubusercontent.com/'))
        self.assertIn(self.pin['commit'], json.loads(
            (ROOT / 'tests/tools/fixtures/codex-thread-identity-candidate/pin.json').read_text()
        )['sourceCommit'])
        self.assertTrue(self.pin['version'].startswith('20.0.48-openusage.'))
        for patch in self.pin['patches']:
            self.assertEqual(digest(ROOT / patch['path']), patch['sha256'])

    def test_runtime_pin_matches_the_linux_build(self):
        runner = (ROOT / 'crates/openusage-locallogs/src/runner.rs').read_text()
        linux = self.pin['executables']['x86_64-unknown-linux-gnu']['sha256']
        match = re.search(r'"x86_64-unknown-linux-gnu" => \{\s*Some\("([0-9a-f]{64})"\)', runner)
        self.assertIsNotNone(match)
        self.assertEqual(match.group(1), linux)

    def test_unpinned_targets_need_an_explicit_measurement(self):
        unpinned = sorted({'aarch64-apple-darwin', 'x86_64-apple-darwin', 'x86_64-pc-windows-msvc'}
                          - set(self.pin['executables']))
        if not unpinned:
            self.skipTest('Every target is pinned.')
        with tempfile.TemporaryDirectory(prefix='openusage-build-pin-') as directory:
            result = subprocess.run([sys.executable, str(SCRIPT), '--target', unpinned[0],
                                     '--out', str(Path(directory) / 'ccusage')],
                                    capture_output=True, text=True, timeout=30)
            self.assertEqual(result.returncode, 1)
            self.assertIn('--allow-unpinned', result.stderr)
            self.assertEqual(list(Path(directory).iterdir()), [])

    def test_pinned_linux_build_uses_a_fixed_image(self):
        # Host compilers and C startup files change the digest, so the pin names an image digest.
        image = self.pin['images']['x86_64-unknown-linux-gnu']
        self.assertRegex(image, r'^docker\.io/library/rust:' + re.escape(self.pin['toolchain'])
                         + r'-[a-z]+@sha256:[0-9a-f]{64}$')

    def test_host_build_of_an_image_target_is_only_a_measurement(self):
        with tempfile.TemporaryDirectory(prefix='openusage-build-pin-') as directory:
            result = subprocess.run([sys.executable, str(SCRIPT), '--target',
                                     'x86_64-unknown-linux-gnu', '--native',
                                     '--out', str(Path(directory) / 'ccusage')],
                                    capture_output=True, text=True, timeout=30,
                                    env={'PATH': '/usr/bin:/bin'})
            self.assertEqual(result.returncode, 1)
            self.assertIn('--allow-unpinned', result.stderr)
            self.assertEqual(list(Path(directory).iterdir()), [])

    def test_existing_output_is_never_replaced(self):
        with tempfile.TemporaryDirectory(prefix='openusage-build-pin-') as directory:
            existing = Path(directory) / 'ccusage'
            existing.write_bytes(b'unchanged')
            result = subprocess.run([sys.executable, str(SCRIPT), '--target',
                                     'x86_64-unknown-linux-gnu', '--out', str(existing)],
                                    capture_output=True, text=True, timeout=30)
            self.assertEqual(result.returncode, 1)
            self.assertEqual(existing.read_bytes(), b'unchanged')


if __name__ == '__main__':
    unittest.main()
