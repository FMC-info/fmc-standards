"""Rule D22: every action that anyone may call is limited.

Copied from fmc-standards (templates/tests/). A view with AllowAny and a write method (login,
password reset, contact form...) without throttle_classes could be called without limits: brute
force, spam, mailbox flooding. Read-only public views (lists of the site, health) are not checked.
EXEMPT lists the views left out on purpose, each with its reason.
"""

from django.test import SimpleTestCase
from django.urls import URLPattern, URLResolver, get_resolver
from rest_framework.permissions import AllowAny
from rest_framework.views import APIView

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


class AnonymousThrottleTest(SimpleTestCase):
    def test_anonymous_actions_have_a_throttle(self):
        missing = sorted(
            {
                f"{route} -> {cls.__module__}.{cls.__name__}"
                for route, cls in views(get_resolver().url_patterns)
                if any(p is AllowAny for p in getattr(cls, "permission_classes", ()))
                and any(hasattr(cls, method) for method in WRITE_METHODS)
                and not getattr(cls, "throttle_classes", ())
                and f"{cls.__module__}.{cls.__name__}" not in EXEMPT
            }
        )
        self.assertEqual(missing, [], "Anonymous actions without throttle_classes (D22)")
