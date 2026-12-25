"""RS-01. Follow each async surface command to the GTK calls without starting GTK."""
from pathlib import Path
import re
import unittest

SRC = Path(__file__).resolve().parents[2] / "desktop/src-tauri/src"
COMMANDS = {
    "save_surface_preferences": {"set_title", "set_size", "set_position", "eval"},
    "remove_surface_instance": {"close"},
    "reset_surface_preferences": {"eval"},
    "set_presentation_mode": {"eval"},
}
SINKS = set.union(*COMMANDS.values())


def functions(filename):
    text = (SRC / filename).read_text()
    text = re.sub(r'//[^\n]*|/\*.*?\*/|"(?:\\.|[^"\\])*"', ' ', text, flags=re.S)
    result = {}
    for match in re.finditer(r'(?m)^(?:pub(?:\(crate\))? )?(async )?fn (\w+)\b[^{]*\{', text):
        prefix = text[:match.start()].rstrip()
        worker = bool(match[1]) or bool(re.search(r'#\[tauri::command\(async\)\]$', prefix))
        end = text.index('\n}', match.end())
        result[match[2]] = worker, text[match.end():end]
    return result


def routes():
    modules = {"commands": functions("surface_commands.rs"), "widgets": functions("widgets.rs")}

    def walk(module, name, main, path):
        if name in path:
            return
        path = (*path, name)
        body = modules[module][name][1]
        # A dispatch guards only the callback body, never later sibling statements.
        stack = []
        tokens = r'\.run_on_main_thread\s*\(\s*(?:move\s*)?\|\s*\||[()]|(widgets::|\.)?(\w+)\s*\('
        for token in re.finditer(tokens, body):
            if token[0] == ')':
                stack.pop()
            elif token[0].startswith('.run_on_main_thread'):
                stack.append(True)
            else:
                safe = main or any(stack)
                stack.append(False)
                prefix, call = token.groups()
                if prefix == '.':
                    if call in SINKS:
                        yield path, call, safe
                else:
                    target = "widgets" if prefix else module
                    if call in modules[target]:
                        yield from walk(target, call, safe, path)

    for command in COMMANDS:
        worker, _ = modules["commands"][command]
        yield from walk("commands", command, not worker, ())


class SurfaceDispatch(unittest.TestCase):
    def test_every_window_mutation_runs_on_main(self):
        found = list(routes())
        for command, expected in COMMANDS.items():
            with self.subTest(command=command):
                calls = [(path, sink, safe) for path, sink, safe in found if path[0] == command]
                self.assertEqual({sink for _, sink, _ in calls}, expected)
                unsafe = [' -> '.join((*path, sink)) for path, sink, safe in calls if not safe]
                self.assertEqual(unsafe, [])


if __name__ == "__main__":
    unittest.main()
