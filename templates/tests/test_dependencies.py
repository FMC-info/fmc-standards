"""Rule D02: an app imports another app only from a lower layer of LAYERS, and common/ imports no app.

Copied from fmc-standards (templates/tests/) by /fmc:standardizza and /fmc:nuovo-sito.
The check reads the source with ast, so it also catches imports inside functions and
dynamic lookups (apps.get_model, import_module...) that point to another app.
Tests may import factories from other apps (allowed by D02).

LAYERS lists the apps from the bottom layer to the top one, with their dotted names: an app may
import the apps of the layers below it, never the ones of its own layer or above. An app that is
not listed imports no app and no app imports it. Empty list: no app imports another app.
The list is a structural choice of the project: reason in PROGETTO.md, changed only with the
user's approval, never to make an import pass.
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

# Bottom layer first, e.g. [{"apps.registry"}, {"apps.crm", "apps.planning"}, {"apps.billing"}].
LAYERS: list[set[str]] = []


def layer_of(app: str) -> int | None:
    """Index of the layer that lists the app, or None when no layer does."""
    return next((index for index, layer in enumerate(LAYERS) if app in layer), None)


def imported_app(module: str) -> str | None:
    """The listed app a module belongs to (the longest listed name it starts with), or None."""
    listed = [app for layer in LAYERS for app in layer if module == app or module.startswith(app + ".")]
    return max(listed, key=len) if listed else None


def may_import(own: str, module: str) -> bool:
    """True when the app `own` may import `module`: its own code, or an app of a lower layer."""
    if module == own or module.startswith(own + "."):
        return True
    own_layer, other = layer_of(own), imported_app(module)
    return own_layer is not None and other is not None and layer_of(other) < own_layer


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
    def test_layers_list_every_app_once(self):
        names = [app for layer in LAYERS for app in layer]
        twice = sorted({app for app in names if names.count(app) > 1})
        self.assertEqual(twice, [], "LAYERS lists an app in more than one layer (D02)")
        missing = sorted(app for app in names if not (BASE_DIR.joinpath(*app.split(".")) / "apps.py").exists())
        self.assertEqual(
            missing, [], "LAYERS lists an app that does not exist (D02): use the dotted name, e.g. apps.crm"
        )

    def test_apps_import_only_lower_layers(self):
        problems = []
        for path in source_files(APPS_DIR):
            own = app_of(path)
            if own is None:
                continue
            for module in imported_names(ast.parse(path.read_text(encoding="utf-8"))):
                if module.startswith("apps.") and not may_import(own, module):
                    problems.append(f"{path.relative_to(BASE_DIR)}: {module}")
        self.assertEqual(
            problems,
            [],
            "An app imports an app that is not in a lower layer of LAYERS (D02): import only downwards, "
            "send an event with a signal of common/signals.py upwards, use string FKs",
        )

    def test_common_imports_no_app(self):
        problems = []
        for path in source_files(COMMON_DIR):
            for module in imported_names(ast.parse(path.read_text(encoding="utf-8"))):
                if module.startswith("apps."):
                    problems.append(f"{path.relative_to(BASE_DIR)}: {module}")
        self.assertEqual(problems, [], "common/ imports an app (D02)")
