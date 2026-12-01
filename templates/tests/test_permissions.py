"""Rule D14: every DRF view declares its permissions explicitly.

Copied from fmc-standards (templates/tests/). A view that relies on the default from
REST_FRAMEWORK settings fails here, so a forgotten permission never ships silently.
Explicit means permission_classes, or get_permissions() when the permission depends on the
action (e.g. read for clients, write for staff), set in the view or in one of the project's
own base classes. DRF's own views (the API root of DefaultRouter) are not project code.
"""

from django.test import SimpleTestCase
from django.urls import URLPattern, URLResolver, get_resolver
from rest_framework.views import APIView


def views(patterns, prefix=""):
    for pattern in patterns:
        if isinstance(pattern, URLResolver):
            yield from views(pattern.url_patterns, prefix + str(pattern.pattern))
        elif isinstance(pattern, URLPattern):
            callback = pattern.callback
            view_class = getattr(callback, "cls", None) or getattr(callback, "view_class", None)
            if view_class and issubclass(view_class, APIView):
                yield prefix + str(pattern.pattern), view_class


def declares_permissions(view_class) -> bool:
    """True if the view or one of the project's own base classes sets its permissions."""
    return any(
        "permission_classes" in vars(cls) or "get_permissions" in vars(cls)
        for cls in view_class.__mro__
        if not cls.__module__.startswith(("rest_framework", "django"))
    )


def is_project_view(view_class) -> bool:
    return not view_class.__module__.startswith(("rest_framework", "django"))


class ExplicitPermissionsTest(SimpleTestCase):
    def test_every_api_view_declares_permission_classes(self):
        missing = sorted(
            {
                f"{route} -> {cls.__module__}.{cls.__name__}"
                for route, cls in views(get_resolver().url_patterns)
                if is_project_view(cls) and not declares_permissions(cls)
            }
        )
        self.assertEqual(missing, [], "Views without explicit permission_classes (D14)")
