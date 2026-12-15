"""Rules B03 and D15: the data of the clients is always limited to their own company.

Copied from fmc-standards (templates/tests/). The limit lives in the client base of
common/viewsets.py (ClientReadViewSet, ClientReportView): a client view that does not use it, or
uses it without the path to the company, would show the data of every client. Checks, for the
views of the project's apps whose permission is IsClient:
- a view with a queryset derives from ClientReadViewSet and sets company_lookup;
- a report (ClientReportView) sets hours_company_lookup;
- a view that overrides get_queryset() calls super().get_queryset(), where the company filter is:
  an override that builds its own queryset would skip it.
EXEMPT lists the views left out on purpose (e.g. the user's own profile), each with its reason.

A project without a client area (no IsClient in common/permissions.py, every view for the staff)
sets NO_CLIENT_AREA = True, with the reason in PROGETTO.md: the test then skips and says why.
Without the flag, a missing IsClient fails with the import error, so a renamed class is noticed.
"""

import inspect

from django.test import SimpleTestCase
from django.urls import URLPattern, URLResolver, get_resolver
from rest_framework.views import APIView

# True only for a project without a client area (reason in PROGETTO.md, Scelte e deroghe).
NO_CLIENT_AREA = False

# Imported here and not at the top: a project without a client area has none of these, and an
# import error at load time would stop the test instead of skipping it.
try:
    from common.permissions import IsClient
    from common.viewsets import ClientReadViewSet, ClientReportView
except ImportError as error:
    IsClient = ClientReadViewSet = ClientReportView = None
    MISSING = str(error)
else:
    MISSING = ""

# "module.ClassName": "reason".
EXEMPT: dict[str, str] = {}


def views(patterns, prefix=""):
    for pattern in patterns:
        if isinstance(pattern, URLResolver):
            yield from views(pattern.url_patterns, prefix + str(pattern.pattern))
        elif isinstance(pattern, URLPattern):
            callback = pattern.callback
            view_class = getattr(callback, "cls", None) or getattr(callback, "view_class", None)
            if view_class and issubclass(view_class, APIView):
                yield prefix + str(pattern.pattern), view_class


def skips_base_queryset(cls, base) -> bool:
    """True when a class between cls and base overrides get_queryset without calling super()."""
    for klass in cls.__mro__:
        if klass is base:
            return False
        method = klass.__dict__.get("get_queryset")
        if method is None:
            continue
        try:
            source = inspect.getsource(method)
        except (OSError, TypeError):
            return True
        return "super(" not in source
    return False


def problem(cls) -> str:
    if issubclass(cls, ClientReportView):
        return "" if cls.hours_company_lookup else "ClientReportView without hours_company_lookup"
    if getattr(cls, "queryset", None) is None:
        return ""
    if not issubclass(cls, ClientReadViewSet):
        return "client queryset outside ClientReadViewSet"
    if not cls.company_lookup:
        return "ClientReadViewSet without company_lookup"
    if skips_base_queryset(cls, ClientReadViewSet):
        return "get_queryset() overridden without super().get_queryset(): the company filter is skipped"
    return ""


class ClientViewsetsTest(SimpleTestCase):
    def test_client_views_are_limited_to_the_own_company(self):
        if MISSING:
            if NO_CLIENT_AREA:
                self.skipTest("no client area in this project (NO_CLIENT_AREA = True, reason in PROGETTO.md)")
            self.fail(
                f"{MISSING}. A project without a client area sets NO_CLIENT_AREA = True in this file, "
                "with the reason in PROGETTO.md"
            )
        problems = set()
        for route, cls in views(get_resolver().url_patterns):
            name = f"{cls.__module__}.{cls.__name__}"
            if not cls.__module__.startswith("apps.") or name in EXEMPT:
                continue
            if not any(p is IsClient for p in getattr(cls, "permission_classes", ())):
                continue
            reason = problem(cls)
            if reason:
                problems.add(f"{route} -> {name}: {reason}")
        self.assertEqual(sorted(problems), [], "Client views not limited to the own company (B03, D15)")
