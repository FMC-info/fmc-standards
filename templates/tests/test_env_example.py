"""Rules E02 and E04: .env.example lists every variable, each with its own explanation.

Copied from fmc-standards (templates/tests/). Fails when:
- a key in .env.example has no comment line right above it (E04);
- a variable read in config/settings/ with config("NAME") is missing from .env.example (E02);
- a key in .env.example is read nowhere: not in config/settings/ and not in docker-entrypoint.sh.
Keys that are commented out (examples such as "# GEOCODER_URL=...") are not checked.
"""

import re
from pathlib import Path

from django.conf import settings
from django.test import SimpleTestCase

BASE_DIR = Path(settings.BASE_DIR)
ENV_EXAMPLE = BASE_DIR / ".env.example"
KEY_LINE = re.compile(r"^([A-Z][A-Z0-9_]*)=")
BANNER = re.compile(r"^#\s*=+\s*$")
CONFIG_CALL = re.compile(r"""\bconfig\(\s*["']([A-Z][A-Z0-9_]*)["']""")
SHELL_VAR = re.compile(r"\$\{?([A-Z][A-Z0-9_]*)")


def env_keys() -> dict[str, int]:
    """Active keys of .env.example with their line number."""
    keys = {}
    for number, line in enumerate(ENV_EXAMPLE.read_text(encoding="utf-8").splitlines(), start=1):
        match = KEY_LINE.match(line)
        if match:
            keys[match.group(1)] = number
    return keys


def read_variables() -> set[str]:
    """Variables read by the settings (config("NAME")) and by the container entrypoint."""
    names = set()
    for path in (BASE_DIR / "config" / "settings").glob("*.py"):
        names |= set(CONFIG_CALL.findall(path.read_text(encoding="utf-8")))
    entrypoint = BASE_DIR / "docker-entrypoint.sh"
    if entrypoint.exists():
        names |= set(SHELL_VAR.findall(entrypoint.read_text(encoding="utf-8")))
    return names


class EnvExampleTest(SimpleTestCase):
    def test_every_key_has_its_comment(self):
        lines = ENV_EXAMPLE.read_text(encoding="utf-8").splitlines()
        missing = []
        for index, line in enumerate(lines):
            match = KEY_LINE.match(line)
            if not match:
                continue
            above = lines[index - 1].strip() if index else ""
            # The line above must be an explanation, not a section banner and not another key.
            if not above.startswith("#") or BANNER.match(above):
                missing.append(f"line {index + 1}: {match.group(1)}")
        self.assertEqual(missing, [], "Keys without their own comment in .env.example (E04)")

    def test_settings_variables_are_in_env_example(self):
        missing = sorted(read_variables() - set(env_keys()) - {"HOME", "PATH"})
        self.assertEqual(missing, [], "Variables read in the code but missing from .env.example (E02)")

    def test_env_example_keys_are_used(self):
        unused = sorted(set(env_keys()) - read_variables())
        self.assertEqual(
            unused, [], "Keys in .env.example that nothing reads (E02): remove them or read them in config/settings/"
        )
