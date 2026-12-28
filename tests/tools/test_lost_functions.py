import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[2] / 'scripts/lost-functions.py'
CONTRACT = ('type Commands = {\n' + ''.join(f'  load_thing_{i}: {{ args: undefined; result: null }};\n' for i in range(25)) + '};\n'
            + 'export type View = {\n' + ''.join(f'  field{i:03}: string;\n' for i in range(60)) + '};\n')
SCREEN = "invoke('load_thing_1'); view.field001;\n"


class LostFunctions(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.git('init', '-q', '-b', 'main')
        self.write('desktop/src/contracts.ts', CONTRACT)
        self.write('desktop/src/page.tsx', SCREEN)
        self.base = self.commit()

    def git(self, *args):
        return subprocess.check_output(['git', '-c', 'user.name=T', '-c', 'user.email=t@example.invalid', '-c', 'core.hooksPath=/dev/null', *args], cwd=self.root, text=True).strip()

    def write(self, path, text):
        target = self.root / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text)

    def commit(self):
        self.git('add', '-A')
        self.git('commit', '-q', '-m', 'step')
        return self.git('rev-parse', 'HEAD')

    def check(self, base, head):
        done = subprocess.run([sys.executable, '-I', str(SCRIPT), base, head], cwd=self.root, capture_output=True, text=True)
        return done.returncode, done.stdout + done.stderr

    def test_moved_function_passes(self):
        (self.root / 'desktop/src/page.tsx').unlink()
        self.write('desktop/src/new.tsx', SCREEN)
        self.assertEqual(self.check(self.base, self.commit())[0], 0)

    def test_lost_command_and_field_fail_by_name(self):
        self.write('desktop/src/page.tsx', 'nothing;\n')
        code, output = self.check(self.base, self.commit())
        self.assertEqual(code, 1)
        self.assertIn('LOST command load_thing_1: was in page.tsx', output)
        self.assertIn('LOST field field001: was in page.tsx', output)

    def test_exception_counts_only_on_the_base(self):
        excuse = 'load_thing_1 = SC-061 removed by the owner\nfield001 = desktop/src/page.tsx\n'
        self.write('desktop/src/page.tsx', 'nothing;\n')
        self.write('scripts/removed-functions.txt', excuse)
        self.assertEqual(self.check(self.base, self.commit())[0], 1)
        self.git('checkout', '-q', '-b', 'decided', self.base)
        self.write('scripts/removed-functions.txt', excuse)
        base = self.commit()
        self.write('desktop/src/page.tsx', 'nothing;\n')
        self.assertEqual(self.check(base, self.commit())[0], 0)

    def test_exception_without_a_decision_or_a_real_path_is_ignored(self):
        self.write('scripts/removed-functions.txt', 'load_thing_1 = not needed\nfield001 = desktop/src/gone.tsx\n')
        base = self.commit()
        self.write('desktop/src/page.tsx', 'nothing;\n')
        self.assertIn('2 lost', self.check(base, self.commit())[1])

    def test_unreadable_contract_fails(self):
        self.write('desktop/src/contracts.ts', 'export {};\n')
        base = self.commit()
        self.assertNotEqual(self.check(base, base)[0], 0)


if __name__ == '__main__':
    unittest.main()
