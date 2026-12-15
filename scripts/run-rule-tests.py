"""Run the rule tests of the plugin (templates/tests/) on a Django project, without copying them.

fmc-standards, used by /fmc:standardizza (step 2, analysis) and before copying the tests into
django/common/tests/. Works on Linux and Windows, with the project's own Python (its virtualenv),
because the tests import the project and Django:

    <project python> <plugin>/scripts/run-rule-tests.py <project>/django [--only test_x ...] [--set KEY=VALUE ...] [--verbose]

- Settings: config/settings/test.py when the project has it (D55); otherwise a throwaway settings
  module that imports the project's settings (config/settings/base.py, or the module named in
  manage.py) after setting the fake keys of the plugin's settings_test.py model, with in-memory
  SQLite, local-memory email and cache. The .env file is never read: python-decouple gets an empty
  repository, as in the model. A key that the project reads without a default and the model does not
  know: --set KEY=VALUE (a fake value, never a real secret).
- Tests: copied into a temporary package (fmc_rule_tests) outside the project; nothing in the project
  changes.
- Output: one line per test file, PASS / FAIL / SKIP with the first line of the reason, then a summary.
  --verbose adds the full tracebacks. Exit code 0 when no test failed, 1 otherwise, 2 for a usage or
  setup error.
"""

import argparse
import ast
import os
import re
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

PLUGIN = Path(__file__).resolve().parent.parent
TEMPLATE_TESTS = PLUGIN / "templates" / "tests"
TEMPLATE_SETTINGS = PLUGIN / "templates" / "django" / "settings_test.py"
PACKAGE = "fmc_rule_tests"


def fake_keys() -> dict[str, str]:
    """The fake keys of the settings_test.py model: the dict iterated by its `for key, value in {...}.items()`."""
    tree = ast.parse(TEMPLATE_SETTINGS.read_text(encoding="utf-8"))
    for node in ast.walk(tree):
        if isinstance(node, ast.For) and isinstance(node.iter, ast.Call) and isinstance(node.iter.func, ast.Attribute):
            if isinstance(node.iter.func.value, ast.Dict):
                return {ast.literal_eval(k): ast.literal_eval(v) for k, v in zip(node.iter.func.value.keys, node.iter.func.value.values)}
    return {}


def project_settings_module(django_dir: Path) -> str:
    """The module the throwaway settings import: config/settings/base.py, or the one manage.py names."""
    if (django_dir / "config" / "settings" / "base.py").is_file():
        return "config.settings.base"
    manage = (django_dir / "manage.py").read_text(encoding="utf-8")
    match = re.search(r"DJANGO_SETTINGS_MODULE['\"]\s*,\s*['\"]([\w.]+)['\"]", manage)
    if not match:
        raise SystemExit("run-rule-tests: cannot find the settings module in manage.py (DJANGO_SETTINGS_MODULE)")
    return match.group(1)


THROWAWAY_SETTINGS = '''"""Throwaway test settings written by run-rule-tests.py (fmc-standards): never in the project."""

import os

try:
    import decouple

    # Never read the .env file: only the fake keys below and real environment variables count.
    decouple.config.config = decouple.Config(decouple.RepositoryEmpty())
except ImportError:
    pass

for key, value in {keys!r}.items():
    os.environ.setdefault(key, value)

from {base} import *  # noqa: E402, F403

DEBUG = False
DATABASES = {{"default": {{"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}}}}
EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
CACHES = {{"default": {{"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}}}
PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
'''


def module_of(test) -> str:
    """test_x for a test of fmc_rule_tests.test_x, also when the module failed to import."""
    match = re.search(rf"{PACKAGE}\.(test_\w+)", test.id())
    return match.group(1) if match else test.id()


def flatten(suite):
    for item in suite:
        if isinstance(item, unittest.TestSuite):
            yield from flatten(item)
        else:
            yield item


def first_line(trace: str) -> str:
    """One line for a failure: the test's message, and for a list of problems how many and the first."""
    lines = [line.strip() for line in trace.strip().splitlines() if line.strip()]
    if not lines:
        return ""
    last = lines[-1]
    # assertEqual(problems, [], "message") ends with "... : message"; an error ends with "Type: text".
    text = last.rsplit(" : ", 1)[1] if " : " in last else last
    extra = re.search(r"First list contains (\d+) additional elements?\.\s*First extra element 0:\s*(.+)", trace)
    if extra:
        text += f" ({extra.group(1)} found, first: {extra.group(2).strip()})"
    return text


def main() -> int:
    parser = argparse.ArgumentParser(description="Run the plugin's rule tests on a Django project.")
    parser.add_argument("django_dir", help="the project's django/ folder (where manage.py is)")
    parser.add_argument("--only", nargs="+", default=[], help="test files to run (test_x or test_x.py)")
    parser.add_argument("--set", nargs="+", default=[], metavar="KEY=VALUE", help="fake value for a key without a default")
    parser.add_argument("--verbose", action="store_true", help="print the full tracebacks")
    args = parser.parse_args()

    django_dir = Path(args.django_dir).resolve()
    if not (django_dir / "manage.py").is_file():
        print(f"run-rule-tests: {django_dir} has no manage.py", file=sys.stderr)
        return 2
    names = sorted(p.stem for p in TEMPLATE_TESTS.glob("test_*.py"))
    if args.only:
        wanted = [Path(n).stem for n in args.only]
        unknown = [n for n in wanted if n not in names]
        if unknown:
            print(f"run-rule-tests: unknown test files: {', '.join(unknown)}", file=sys.stderr)
            return 2
        names = wanted
    extra = {}
    for item in args.set:
        key, sep, value = item.partition("=")
        if not sep:
            print(f"run-rule-tests: --set wants KEY=VALUE, not {item}", file=sys.stderr)
            return 2
        extra[key] = value

    work = Path(tempfile.mkdtemp(prefix="fmc-rule-tests-"))
    try:
        package = work / PACKAGE
        package.mkdir()
        (package / "__init__.py").write_text("", encoding="utf-8")
        for name in names:
            shutil.copy(TEMPLATE_TESTS / f"{name}.py", package / f"{name}.py")
        if (django_dir / "config" / "settings" / "test.py").is_file() and not extra:
            settings_module = "config.settings.test"
            how = "config/settings/test.py of the project"
        else:
            base = project_settings_module(django_dir)
            keys = {**fake_keys(), **extra}
            (work / "fmc_rule_settings.py").write_text(THROWAWAY_SETTINGS.format(keys=keys, base=base), encoding="utf-8")
            settings_module = "fmc_rule_settings"
            how = f"throwaway settings on {base}"
        print(f"run-rule-tests: {len(names)} test files, settings: {how}")

        sys.path[:0] = [str(django_dir), str(work)]
        os.chdir(django_dir)
        os.environ["DJANGO_SETTINGS_MODULE"] = settings_module
        try:
            import django
            from django.test.runner import DiscoverRunner

            django.setup()
        except Exception as error:  # noqa: BLE001 - any setup error is reported, with its type
            print(f"run-rule-tests: the project does not start with these settings: {type(error).__name__}: {error}", file=sys.stderr)
            print("run-rule-tests: a key without a default can be given a fake value with --set KEY=VALUE", file=sys.stderr)
            return 2

        runner = DiscoverRunner(verbosity=0, interactive=False)
        suite = runner.build_suite([f"{PACKAGE}.{name}" for name in names])
        tests = list(flatten(suite))
        runner.setup_test_environment()
        old_config = runner.setup_databases(aliases=runner.get_databases(suite))
        try:
            result = unittest.TextTestRunner(stream=open(os.devnull, "w"), verbosity=0).run(suite)  # noqa: SIM115
        finally:
            runner.teardown_databases(old_config)
            runner.teardown_test_environment()

        problems: dict[str, list[tuple[str, str]]] = {}
        for test, trace in result.failures + result.errors:
            problems.setdefault(module_of(test), []).append((test.id(), trace))
        skipped: dict[str, list[str]] = {}
        for test, reason in result.skipped:
            skipped.setdefault(module_of(test), []).append(reason)
        counts: dict[str, int] = {}
        for test in tests:
            counts[module_of(test)] = counts.get(module_of(test), 0) + 1

        passed = failed = skips = 0
        for name in names:
            if name in problems:
                failed += 1
                print(f"FAIL {name}.py: {first_line(problems[name][0][1])}")
                if args.verbose:
                    for test_id, trace in problems[name]:
                        print(f"--- {test_id}\n{trace}")
            elif skipped.get(name) and len(skipped[name]) == counts.get(name, 0):
                skips += 1
                print(f"SKIP {name}.py: {skipped[name][0]}")
            else:
                passed += 1
                print(f"PASS {name}.py ({counts.get(name, 0)} tests)")
        print(f"run-rule-tests: {passed} passed, {failed} failed, {skips} skipped")
        return 1 if failed else 0
    finally:
        os.chdir(PLUGIN)
        shutil.rmtree(work, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
