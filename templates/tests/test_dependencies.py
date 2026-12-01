"""Rule D02: Django apps never import each other, and common/ imports no app.

Copied from fmc-standards (templates/tests/) by /fmc:standardizza and /fmc:nuovo-sito.
The check reads the source with ast, so it also catches imports inside functions and
dynamic lookups (apps.get_model, import_module...) that point to another app.
Tests may import factories from other apps (allowed by D02).
"""

import ast
from pathlib import Path

from django.conf import settings
from django.test import SimpleTestCase

BASE_DIR = Path(settings.BASE_DIR)
APPS_DIR = BASE_DIR / "apps"
COMMON_DIR = BASE_DIR / "common"
SKIPPED_PARTS = {"tests", "migrations", "__pycache__"}
DYNAMIC_LOOKUPS = {"get_model", "get_registered_model", "get_app_config", "import_module", "import_string"}


def app_of(path: Path) -> str | None:
    """Dotted name of the app that contains the file (apps.crm, apps.system.logs), or None."""
    current = path.parent
    while APPS_DIR in current.parents:
        if (current / "apps.py").exists():
            return ".".join(current.relative_to(BASE_DIR).parts)
        current = current.parent
    return None


def source_files(root: Path):
    for path in root.rglob("*.py"):
        if not SKIPPED_PARTS.intersection(path.relative_to(root).parts):
            yield path


def imported_names(tree: ast.AST):
    """Every module named by an import or by a string passed to a dynamic lookup."""
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            yield from (alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module and node.level == 0:
            yield node.module
        elif isinstance(node, ast.Call):
            func = node.func
            name = func.attr if isinstance(func, ast.Attribute) else getattr(func, "id", "")
            if name in DYNAMIC_LOOKUPS:
                for arg in node.args:
                    if isinstance(arg, ast.Constant) and isinstance(arg.value, str):
                        yield (
                            f"apps.{arg.value}"
                            if name in {"get_model", "get_app_config", "get_registered_model"}
                            else arg.value
                        )


class AppDependenciesTest(SimpleTestCase):
    def test_apps_do_not_import_each_other(self):
        problems = []
        for path in source_files(APPS_DIR):
            own = app_of(path)
            if own is None:
                continue
            for module in imported_names(ast.parse(path.read_text(encoding="utf-8"))):
                if module.startswith("apps.") and not (module == own or module.startswith(own + ".")):
                    problems.append(f"{path.relative_to(BASE_DIR)}: {module}")
        self.assertEqual(problems, [], "Apps import other apps (D02): use string FKs or signals in common/signals.py")

    def test_common_imports_no_app(self):
        problems = []
        for path in source_files(COMMON_DIR):
            for module in imported_names(ast.parse(path.read_text(encoding="utf-8"))):
                if module.startswith("apps."):
                    problems.append(f"{path.relative_to(BASE_DIR)}: {module}")
        self.assertEqual(problems, [], "common/ imports an app (D02)")
