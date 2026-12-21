"""Settings for the test suite (D55).

python <project>/django/manage.py test <project>/django --settings=config.settings.test

The second path is the label: manage.py test looks for tests in the current folder, not in django/.

The tests never read the .env file: only real environment variables count, and on the PC there are
none, so the suite runs on in-memory SQLite. The CI sets DB_ENGINE=postgres and the DB_* values of
its database service in the YAML (env:), never in front of the command (G15), and the same file then
runs the suite on PostgreSQL. Tests that need PostgreSQL skip with a reason on SQLite (D56).

Addresses of other services used by the tests (Valkey, Photon...) are settings of this file too, with
the service on the developer's PC as default; the CI sets its own in the YAML (env:). Never in front of
the command, never in a script that sets variables and then runs the tests (D55).
"""

import os

import decouple

# python-decouple reads .env on its first call: hand it an empty repository first, so base.py and
# this file only see real environment variables. A value in a developer's .env (a feature switch, a
# database) can no longer change the result of the tests.
decouple.config.config = decouple.Config(decouple.RepositoryEmpty())

# Keys that base.py reads without a default: fake values, so the tests run without a .env.
# A real variable (from the CI YAML) wins. Add here every key of the project without a default.
for key, value in {
    "SECRET_KEY": "test-not-a-real-secret-key-0123456789-abcdefghijklmnopqrstuvwxyz",
    "EMAIL_HOST_USER": "test@example.com",
    "EMAIL_HOST_PASSWORD": "test-not-a-real-password",
    "DEFAULT_FROM_EMAIL": "test@example.com",
    "CORS_ALLOWED_ORIGINS": "http://localhost",
    "CSRF_TRUSTED_ORIGINS": "http://localhost",
}.items():
    os.environ.setdefault(key, value)

from decouple import config  # noqa: E402

from .base import *  # noqa: E402, F403

DEBUG = False

if config("DB_ENGINE", default="") == "postgres":
    # The CI job with the PostgreSQL service: concurrency (select_for_update) and column lengths are
    # only checked here. Django creates and drops test_<DB_NAME>.
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": config("DB_NAME"),
            "USER": config("DB_USER"),
            "PASSWORD": config("DB_PASSWORD"),
            "HOST": config("DB_HOST", default="127.0.0.1"),
            "PORT": config("DB_PORT", default="5432"),
        }
    }
else:
    # In-memory SQLite: same result on the PC and in the CI job without a database service.
    DATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}}

# Emails stay in django.core.mail.outbox; nothing leaves the machine.
EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"

# Cache (throttling, MFA counters) isolated in the test process.
CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}

# Cheap password hashing: the tests check the login, not the strength of the hash (D46).
PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]

# A test whose service does not answer skips on the PC and fails in the CI (GitHub sets CI=true).
TEST_SERVICES_REQUIRED = config("CI", default=False, cast=bool)

# External services of the tests, one setting each (D55). Example for a site with a chat (P19):
# TEST_REDIS_URL = config("TEST_REDIS_URL", default="redis://127.0.0.1:6379/15")
