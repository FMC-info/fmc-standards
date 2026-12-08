"""Rule D14: the shared permission classes do what their names promise.

Copied from fmc-standards (templates/tests/). test_permissions.py checks that every view declares
its permissions; this file checks the classes themselves, on their own. Without it a broken
PublicReadOnly goes unnoticed as long as the public views happen to have no write methods (the
views answer 405 anyway), and the first public view that gets one would be open.
No database: the users are unsaved instances, the request only needs a method and a user.
"""

from types import SimpleNamespace

from django.contrib.auth import get_user_model
from django.contrib.auth.models import AnonymousUser
from django.test import SimpleTestCase
from rest_framework.exceptions import APIException

from common.permissions import IsClient, IsStaff, PublicReadOnly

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


class PublicReadOnlyTest(SimpleTestCase):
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
    def test_any_logged_in_user_passes_anonymous_does_not(self):
        self.assertTrue(allowed(IsClient, "GET", user()))
        self.assertFalse(allowed(IsClient, "GET", AnonymousUser()))


class IsStaffTest(SimpleTestCase):
    def test_only_staff_and_superuser_pass(self):
        self.assertTrue(allowed(IsStaff, "GET", user(is_staff=True)))
        self.assertTrue(allowed(IsStaff, "POST", user(is_superuser=True)))
        self.assertFalse(allowed(IsStaff, "GET", user()))
        self.assertFalse(allowed(IsStaff, "GET", AnonymousUser()))
