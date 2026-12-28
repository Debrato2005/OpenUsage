"""OU-REL-005, OU-SEC-018, OU-UI-011, AT-31. Run by both Cargo suites."""
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import unittest

ROOT = Path.cwd()
BINARY, MODE = sys.argv[1:]
CLI = MODE == "cli"
TRACE = ROOT / "trace"
STAGES = ("create", "write", "sync", "publish", "dirsync")


def snapshot(directory):
    def entry(path):
        info = path.lstat()
        assert stat.S_ISREG(info.st_mode)
        return info.st_ino, info.st_mode, info.st_mtime_ns, path.read_bytes()

    return {path.name: entry(path) for path in directory.iterdir()}


def content(path, receipt=None):
    assert stat.S_IMODE(path.lstat().st_mode) == 0o600
    raw = path.read_bytes()
    if path.suffix == ".json":
        stamp = json.loads(raw)["exportedAt"]
        assert stamp and (receipt is None or receipt["exportedAt"] == stamp)
        raw = raw.replace(stamp.encode(), b"TIMESTAMP", 1)
    return raw


def desktop_result(proc, label):
    values = [line.split(label, 1)[1] for line in proc.stdout.splitlines() if label in line]
    assert len(values) == 1, proc
    return json.loads(values[0])


class Export(unittest.TestCase):
    def invoke(self, consent=False, fault=None, human=False):
        env = dict(HOME=str(self.home), PATH="/nonexistent", TZ="UTC", LC_ALL="C.UTF-8",
                   TMPDIR=str(self.home), XDG_RUNTIME_DIR=str(self.home),
                   DBUS_SESSION_BUS_ADDRESS="unix:path=" + str(self.home / "absent"))
        for name in ("data", "config", "cache", "state"):
            env[f"XDG_{name.upper()}_HOME"] = str(self.home / name)
        if CLI:
            args = [BINARY, "export", "--scope", self.route, "--format", self.fmt,
                    "--yes", "--output", self.dest]
            if consent:
                args.append("--overwrite")
            if not human:
                args.append("--json")
        else:
            env.update(OU_ENOSPC_CHILD=self.route, FORMAT=self.fmt,
                       CONSENT="yes" if consent else "no")
            args = [BINARY, "--exact", "desktop_child", "--nocapture"]
        if fault:
            args = [TRACE, self.out, fault, *args]
        return subprocess.run(args, env=env, cwd=self.home, capture_output=True,
                              text=True, timeout=45)

    def success(self, consent=False):
        proc = self.invoke(consent)
        self.assertEqual(proc.returncode, 0, proc)
        rec = json.loads(proc.stdout) if CLI else desktop_result(proc, "RECEIPT ")
        path = Path(rec["destination"]) if CLI else self.out / rec["fileName"]
        self.assertEqual(path.parent, self.out)
        if self.named:
            self.assertEqual(path, self.dest)
        self.assertEqual(path.suffix, "." + self.fmt)
        if self.route == "application":
            self.assertEqual(int(rec["byteCount"]), path.stat().st_size)
            self.assertGreater(int(rec["recordCount"]), 0)
        else:
            self.assertGreater(rec["rowCount"], 0)
        raw = content(path, rec)
        self.assertTrue(raw)
        return path, raw

    def refused(self):
        before = snapshot(self.out)
        proc = self.invoke()
        self.assertGreater(proc.returncode, 0, proc)
        if CLI:
            self.assertEqual(json.loads(proc.stdout)["error"]["code"], "file_exists")
        else:
            self.assertEqual(desktop_result(proc, "FAILURE "), "export_file_exists")
        self.assertEqual(snapshot(self.out), before)

    def guidance(self, proc, human, published):
        if human:
            self.assertFalse(proc.stdout)
            message = proc.stderr
        elif CLI:
            body = json.loads(proc.stdout)
            self.assertNotIn("destination", body)
            self.assertTrue(body["error"]["code"])
            message = body["error"]["message"]
        else:
            # Publication is observable on disk. CommandError carries no prose or receipt.
            self.assertEqual(desktop_result(proc, "FAILURE "), "insufficient_space")
            return
        message = message.lower()
        self.assertRegex(message, r"\b(space|disk full|storage full|enospc)\b")
        self.assertRegex(message, r"\bfree (?:up |some |more )*(?:disk |storage )?space|make room|"
                         r"clear .*space|(?:another|different) (?:drive|folder|location|destination)")
        visible = r"\b(?:published|saved|written|visible|replaced|exists|created)\b"
        negative = (r"\b(?:(?:not|never|wasn't|isn't|couldn't) (?:be )?|"
                    r"(?:nothing|no (?:export file|export|file)) (?:was |has been |is )?|"
                    r"without (?:being )?)" + visible)
        if published:
            self.assertNotRegex(message, negative)
            self.assertRegex(message, visible)
            self.assertRegex(message, r"durab|sync|persist|survive|power loss|crash|lost")
            self.assertRegex(message, r"uncertain|unconfirmed|unknown|failed|failure|may|might|"
                             r"could not|cannot|couldn't|can't|not |unsynced|unverified")
        else:
            self.assertNotRegex(re.sub(negative, "", message), r"\b(?:published|saved|replaced|visible)\b")
        self.assertRegex(message, r"retry|try again|check|verify|inspect|confirm|"
                         r"(?:another|different) (?:drive|folder|location|destination)")
        if published:
            self.assertRegex(message, r"check|verify|inspect|confirm|overwrite|replace|"
                             r"new name|different name|another name|keep")

    def exercise(self, stage, overwrite, human, control):
        if overwrite:
            self.dest.write_bytes(b"existing synthetic export")
            self.refused()
        initial = snapshot(self.out)
        proc = self.invoke(overwrite, stage, human)
        self.assertIn(proc.returncode, range(1, 126) if CLI else [1], proc)
        after = snapshot(self.out)
        published = after != initial
        if stage == "dirsync":
            print(self.route, self.fmt, "overwrite", overwrite, "human", human,
                  "published", published, flush=True)
        if published:
            self.assertEqual(stage, "dirsync")
            changed = [self.out / key for key in after if after[key] != initial.get(key)]
            self.assertEqual(len(changed), 1)
            path = changed[0]
            if self.named:
                self.assertEqual(path, self.dest)
            else:
                self.assertEqual(path.suffix, "." + self.fmt)
                self.assertFalse(path.name.startswith("."))
            self.assertEqual(content(path), control)
            self.assertEqual(set(after), set(initial) | {path.name})
            self.assertEqual(after["prior"], initial["prior"])
        needs_consent = self.named and self.dest.exists()
        if needs_consent:
            self.refused()
        retry, raw = self.success(needs_consent)
        self.assertEqual(raw, control)
        remaining = snapshot(self.out)
        del remaining[retry.name]
        if self.named:
            after.pop(retry.name, None)
        self.assertEqual(remaining, after)
        for name in list(snapshot(self.out)):
            if name != "prior":
                (self.out / name).unlink()
        self.guidance(proc, human, published)

    def test_matrix(self):
        routes = ("readings", "local", "all") if CLI else (
            "latest", "quota", "activity", "local", "application")
        for size in (("small", "large") if CLI else ("large",)):
            self.home = ROOT / size if CLI else ROOT
            self.out = self.home / "out"
            self.out.mkdir(mode=0o700)
            (self.out / "prior").write_bytes(b"unrelated")
            for self.route in routes:
                self.named = CLI or self.route == "local"
                for self.fmt in (("json",) if self.route in ("all", "application")
                                 else ("csv", "json")):
                    self.dest = self.out / ("usage." + self.fmt)
                    path, control = self.success()
                    path.unlink()
                    print(size, self.route, self.fmt, len(control), flush=True)
                    if CLI or self.route in ("latest", "local", "application"):
                        self.assertEqual(len(control) > 65536, size == "large")
                    for stage in (("write",) if size == "small" else STAGES):
                        for overwrite in ((False, True) if self.named else (False,)):
                            for human in ((False, True) if CLI else (False,)):
                                case = (size, self.route, self.fmt, stage, overwrite, human)
                                with self.subTest(case=case):
                                    self.exercise(stage, overwrite, human, control)


if __name__ == "__main__":
    os.umask(0o077)
    subprocess.run(["cc", "-Wall", "-Wextra", "-Werror", Path(__file__).with_name("trace.c"),
                    "-o", TRACE], check=True, timeout=30)
    unittest.main(argv=[sys.argv[0]])
