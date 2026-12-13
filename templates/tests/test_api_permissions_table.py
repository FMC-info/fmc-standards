"""Rule B03: every table and every action exposed by the API is in the permissions table.

Copied from fmc-standards (templates/tests/). docs/permessi.md says who reads and who writes each
table (B03): an endpoint added without its row would ship without anyone having decided its
permissions. Checks, for the views of the project's apps:
- a view with a queryset: the name of its model is in the first cell of a row of the tables of
  docs/permessi.md (e.g. "| Contract |", "| Impostazioni (`AppSettings`) |"), not just anywhere in the
  text, where a mention in a note would be enough;
- a view without a queryset (reports, actions): one segment of its URL is in the first two cells of a
  row (e.g. "hours-by-month");
- a view that anyone may call with POST (AllowAny): its URL segment is in a row of the table.
EXEMPT lists the views left out on purpose, each with its reason.
"""

import re
from pathlib import Path

from django.conf import settings
from django.test import SimpleTestCase
from django.urls import URLPattern, URLResolver, get_resolver
from rest_framework.permissions import AllowAny
from rest_framework.views import APIView

ROOT = Path(settings.BASE_DIR).parent
# Before fmc-standards 0.11 the table was in PROGETTO.md.
TABLE_FILES = (ROOT / "docs" / "permessi.md", ROOT / "PROGETTO.md")
# "module.ClassName": "reason".
EXEMPT: dict[str, str] = {}
WRITE_METHODS = ("post", "put", "patch", "delete")


def views(patterns, prefix=""):
    for pattern in patterns:
        if isinstance(pattern, URLResolver):
            yield from views(pattern.url_patterns, prefix + str(pattern.pattern))
        elif isinstance(pattern, URLPattern):
            callback = pattern.callback
            view_class = getattr(callback, "cls", None) or getattr(callback, "view_class", None)
            if view_class and issubclass(view_class, APIView):
                yield prefix + str(pattern.pattern), view_class


def segments(route: str) -> list[str]:
    """Words of the URL that can name it: no languages, parameters, regex or generic parts."""
    words = []
    for part in route.replace("^", "").replace("$", "").split("/"):
        if not part or part.startswith(("<", "(", "?")) or len(part) <= 2 or part in {"api", "manage", "crm", "client"}:
            continue
        words.append(part.split(".")[0])
    return words


def table_text() -> str:
    for path in TABLE_FILES:
        if path.exists():
            return path.read_text(encoding="utf-8")
    return ""


def row_heads(text: str) -> list[str]:
    """First two cells of every table row (name of the table or action, and its URL), header excluded."""
    heads = []
    for line in text.splitlines():
        cells = [c.strip() for c in line.strip().strip("|").split("|")] if line.lstrip().startswith("|") else []
        if len(cells) < 2 or set(cells[0]) <= {"-", ":", " "} or cells[0] in {"Tabella", "Azione"}:
            continue
        heads.append(" ".join(cells[:2]))
    return heads


def in_heads(word: str, heads: list[str]) -> bool:
    return any(re.search(rf"(?<![\w-]){re.escape(word)}(?![\w-])", head) for head in heads)


def anonymous_writer(view_class) -> bool:
    permissions = getattr(view_class, "permission_classes", ())
    return any(p is AllowAny for p in permissions) and any(hasattr(view_class, m) for m in WRITE_METHODS)


class PermissionsTableTest(SimpleTestCase):
    def test_every_api_view_is_in_the_permissions_table(self):
        text = table_text()
        self.assertTrue(text, "docs/permessi.md is missing (B03)")
        heads = row_heads(text)
        missing = set()
        for route, cls in views(get_resolver().url_patterns):
            name = f"{cls.__module__}.{cls.__name__}"
            if name in EXEMPT:
                continue
            if anonymous_writer(cls):
                if not any(in_heads(word, heads) for word in segments(route)):
                    missing.add(f"{route} (anonymous action) -> {name}")
                continue
            if not cls.__module__.startswith("apps."):
                continue
            queryset = getattr(cls, "queryset", None)
            if queryset is not None:
                if not in_heads(queryset.model.__name__, heads):
                    missing.add(f"{route} (table {queryset.model.__name__}) -> {name}")
            elif not any(in_heads(word, heads) for word in segments(route)):
                missing.add(f"{route} -> {name}")
        self.assertEqual(sorted(missing), [], "API views missing from docs/permessi.md (B03): add their row")
