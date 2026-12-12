"""Settings for the test suite (D55).

python <project>/django/manage.py test --settings=config.settings.test
No variables before the command and no .env value that matters: what the tests need is fixed here.
"""

from .base import *  # noqa: F403

DEBUG = False

# In-memory SQLite: same result on the PC, in CI and on any machine, whatever DB_ENGINE says.
DATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}}

# Emails stay in django.core.mail.outbox; nothing leaves the machine.
EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"

# Cache (throttling, MFA counters) isolated in the test process.
CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}

# Cheap password hashing: the tests check the login, not the strength of the hash (D46).
PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
