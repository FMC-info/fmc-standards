"""Rule D14: the shared permission classes do what their names promise.

Copied from fmc-standards (templates/tests/). test_permissions.py checks that every view declares
its permissions; this file checks the classes themselves, on their own. Without it a broken
PublicReadOnly goes unnoticed as long as the public views happen to have no write methods (the
views answer 405 anyway), and the first public view that gets one would be open.
No database: the users are unsaved instances, the request only needs a method and a user.

IsStaff is always there. A project without a client area (no IsClient) sets NO_CLIENT_AREA = True,
one without public pages (no PublicReadOnly) sets NO_PUBLIC_PAGES = True, each with the reason in
PROGETTO.md: those tests then skip and say why. Without the flag, a missing class fails.
"""

from types import SimpleNamespace

from django.contrib.auth import get_user_model
from django.contrib.auth.models import AnonymousUser
from django.test import SimpleTestCase
from rest_framework.exceptions import APIException

from common import permissions
from common.permissions import IsStaff

# True only for a project without a client area / without public pages (reason in PROGETTO.md).
NO_CLIENT_AREA = False
NO_PUBLIC_PAGES = False

IsClient = getattr(permissions, "IsClient", None)
PublicReadOnly = getattr(permissions, "PublicReadOnly", None)

READ_METHODS = ("GET", "HEAD", "OPTIONS")
WRITE_METHODS = ("POST", "PUT", "PATCH", "DELETE")


def user(**flags):
    return get_user_model()(**{get_user_model().USERNAME_FIELD: "someone@example.com", **flags})


def allowed(permission, method, who) -> bool:
    """has_permission() as DRF uses it: a refusal can be False or an exception (403/405)."""
    request = SimpleNamespace(method=method, user=who)
    try:
        return bool(permission().has_permission(request, None))
    except APIException:
        return False


def require(test, permission, name, flag, flag_name):
    """Skip with the reason when the project declares it has no such class, fail when it just lacks it."""
    if permission is not None:
        return
    if flag:
        test.skipTest(f"no {name} in this project ({flag_name} = True, reason in PROGETTO.md)")
    test.fail(
        f"{name} is not in common/permissions.py. A project without it sets {flag_name} = True in this file, with the reason in PROGETTO.md"
    )


class PublicReadOnlyTest(SimpleTestCase):
    def setUp(self):
        require(self, PublicReadOnly, "PublicReadOnly", NO_PUBLIC_PAGES, "NO_PUBLIC_PAGES")

    def test_reads_are_open_to_everyone(self):
        for who in (AnonymousUser(), user(), user(is_staff=True)):
            for method in READ_METHODS:
                with self.subTest(method=method, who=who):
                    self.assertTrue(allowed(PublicReadOnly, method, who))

    def test_writes_are_refused_to_everyone(self):
        for who in (AnonymousUser(), user(), user(is_staff=True), user(is_superuser=True)):
            for method in WRITE_METHODS:
                with self.subTest(method=method, who=who):
                    self.assertFalse(allowed(PublicReadOnly, method, who))


class IsClientTest(SimpleTestCase):
    def setUp(self):
        require(self, IsClient, "IsClient", NO_CLIENT_AREA, "NO_CLIENT_AREA")

    def test_any_logged_in_user_passes_anonymous_does_not(self):
        self.assertTrue(allowed(IsClient, "GET", user()))
        self.assertFalse(allowed(IsClient, "GET", AnonymousUser()))


class IsStaffTest(SimpleTestCase):
    def test_only_staff_and_superuser_pass(self):
        self.assertTrue(allowed(IsStaff, "GET", user(is_staff=True)))
        self.assertTrue(allowed(IsStaff, "POST", user(is_superuser=True)))
        self.assertFalse(allowed(IsStaff, "GET", user()))
        self.assertFalse(allowed(IsStaff, "GET", AnonymousUser()))
