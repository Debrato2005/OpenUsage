"""Process-directed SIGXFSZ at export file sync, Linux x86_64."""
import json
import os
from pathlib import Path
import subprocess
import sys
import unittest

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "enospc"))
import matrix as driver


class Interrupted(driver.Export):
    def exercise_signal(self, overwrite):
        if driver.CLI:
            unrelated = ".openusage-export-Ab34Cd.tmp"
        elif self.named:
            unrelated = ".openusage-local-usage-Ab34Cd56Ef78Gh90.pending"
        else:
            kind = "application" if self.route == "application" else "readings"
            unrelated = f"openusage-{kind}-Ab34Cd56Ef78Gh90.{self.fmt}.pending"
        control_path, control = self.success()
        control_path.unlink()
        (self.out / unrelated).write_bytes(control)
        if overwrite:
            self.dest.write_bytes(b"existing synthetic export")
        before = driver.snapshot(self.out)
        proc = self.invoke(overwrite, "signal")
        self.assertIn("process SIGXFSZ injected", proc.stderr, proc)
        after = driver.snapshot(self.out)
        published = self.named and after.get(self.dest.name) != before.get(self.dest.name)
        expected = before.copy()
        if published:
            self.assertEqual(driver.content(self.dest), control)
            expected[self.dest.name] = after[self.dest.name]
        elif not self.named:
            for name in after.keys() - before.keys():
                path = self.out / name
                if path.suffix == "." + self.fmt and not name.startswith("."):
                    self.assertFalse(published)
                    self.assertEqual(driver.content(path), control)
                    expected[name] = after[name]
                    published = True
        if proc.returncode == 0:
            self.assertTrue(published, proc)
        for name, entry in expected.items():
            self.assertEqual(after.get(name), entry)
        consent = self.named and self.dest.exists()
        if consent:
            refused = self.invoke()
            self.assertGreater(refused.returncode, 0, refused)
            if driver.CLI:
                self.assertEqual(json.loads(refused.stdout)["error"]["code"], "file_exists")
            else:
                self.assertEqual(driver.desktop_result(refused, "FAILURE "), "export_file_exists")
            remaining = driver.snapshot(self.out)
            self.assertLessEqual(remaining.keys(), after.keys())
            for name, entry in expected.items():
                self.assertEqual(remaining.get(name), entry)
        retry, raw = self.success(consent)
        self.assertEqual(raw, control)
        final = driver.snapshot(self.out)
        if not self.named:
            self.assertNotIn(retry.name, expected)
        expected[retry.name] = final[retry.name]
        print(self.route, self.fmt, overwrite, proc.returncode,
              "extra at exit", sorted(after.keys() - before.keys()),
              "extra after retry", sorted(final.keys() - expected.keys()), flush=True)
        self.assertEqual(set(final), set(expected))
        self.assertEqual(final, expected)

    def test_matrix(self):
        self.home = driver.ROOT
        self.out = self.home / "out"
        routes = ("readings", "local", "all") if driver.CLI else (
            "latest", "quota", "activity", "local", "application")
        for self.route in routes:
            self.named = driver.CLI or self.route == "local"
            for self.fmt in (("json",) if self.route in ("all", "application")
                             else ("csv", "json")):
                self.dest = self.out / ("usage." + self.fmt)
                for overwrite in ((False, True) if self.named else (False,)):
                    case = f"{self.route}-{self.fmt}-{overwrite}"
                    self.out.mkdir(mode=0o700)
                    with self.subTest(case=case):
                        self.exercise_signal(overwrite)
                    self.out.rename(self.home / case)


if __name__ == "__main__":
    os.umask(0o077)
    subprocess.run(["cc", "-Wall", "-Wextra", "-Werror", HERE / "trace.c",
                    "-o", driver.TRACE], check=True, timeout=30)
    unittest.main(argv=[sys.argv[0]])
