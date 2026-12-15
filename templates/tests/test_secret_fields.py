"""Rule D38: secrets stored in the database are encrypted and never readable through the API.

Copied from fmc-standards (templates/tests/). Two checks:
- every model field built on EncryptedTextField (common/fields.py) is write-only in every
  ModelSerializer that lists it, so a password or token can be set from the management pages but
  never read back;
- every text field whose name says it holds a secret (password, secret, token, api key, private key,
  credential) is an EncryptedTextField. A plain CharField named ftp_password is a password in clear
  text in the database, the backups and, if a serializer lists it, the API. The user's own password
  (a hash, AbstractBaseUser.password) is not a stored secret.
EXEMPT lists the fields left out on purpose (a hash, a public link token), each with its reason.

A run that finds no secret at all fails: a test that checks nothing would stay green forever. A
project that stores no secrets sets NO_STORED_SECRETS = True, with the reason in PROGETTO.md.
"""

import importlib
import pkgutil
import re

from django.apps import apps
from django.contrib.auth.base_user import AbstractBaseUser
from django.db.models import CharField, TextField
from django.test import SimpleTestCase
from rest_framework import serializers

# True only for a project that stores no secrets (reason in PROGETTO.md, Scelte e deroghe).
NO_STORED_SECRETS = False

# "app_label.ModelName.field": "reason".
EXEMPT: dict[str, str] = {}

SECRET_NAME = re.compile(r"password|passwd|secret|token|api_?key|private_?key|credential", re.IGNORECASE)


def project_models():
    for config in apps.get_app_configs():
        if config.name.startswith(("apps.", "common")):
            yield from config.get_models()


def encrypted_fields(model) -> set[str]:
    return {field.name for field in model._meta.get_fields() if type(field).__name__ == "EncryptedTextField"}


def plain_secret_fields(model) -> list[str]:
    """Text fields named like a secret that are not encrypted."""
    found = []
    for field in model._meta.concrete_fields:
        if type(field).__name__ == "EncryptedTextField" or not isinstance(field, (CharField, TextField)):
            continue
        if not SECRET_NAME.search(field.name):
            continue
        if field.name == "password" and issubclass(model, AbstractBaseUser):
            continue  # the hash of the user's own password
        name = f"{model._meta.label}.{field.name}"
        if name not in EXEMPT:
            found.append(name)
    return found


def load_serializer_modules():
    """Import every serializers module of the project's apps, so their classes are registered."""
    for config in apps.get_app_configs():
        if not config.name.startswith(("apps.", "common")):
            continue
        package = importlib.import_module(config.name)
        for module in pkgutil.walk_packages(package.__path__, config.name + "."):
            if module.name.rsplit(".", 1)[-1] == "serializers":
                importlib.import_module(module.name)


def model_serializers(base=serializers.ModelSerializer):
    for cls in base.__subclasses__():
        yield cls
        yield from model_serializers(cls)


class SecretFieldsTest(SimpleTestCase):
    def test_something_is_checked(self):
        if NO_STORED_SECRETS:
            self.skipTest("this project stores no secrets (NO_STORED_SECRETS = True, reason in PROGETTO.md)")
        found = [model for model in project_models() if encrypted_fields(model) or plain_secret_fields(model)]
        self.assertTrue(
            found,
            "No secret field found (D38): the test checked nothing. Secrets are EncryptedTextField; "
            "a project that stores no secrets sets NO_STORED_SECRETS = True, with the reason in PROGETTO.md",
        )

    def test_secret_named_fields_are_encrypted(self):
        plain = [name for model in project_models() for name in plain_secret_fields(model)]
        self.assertEqual(
            sorted(plain),
            [],
            "Secrets stored in clear text (D38): use EncryptedTextField (and write_only in the serializers), "
            "or list the field in EXEMPT with the reason if it is not a secret",
        )

    def test_encrypted_fields_are_write_only(self):
        load_serializer_modules()
        exposed = []
        for cls in set(model_serializers()):
            model = getattr(getattr(cls, "Meta", None), "model", None)
            if model is None or not cls.__module__.startswith(("apps.", "common")):
                continue
            secrets = encrypted_fields(model)
            if not secrets:
                continue
            fields = cls().fields
            exposed += [
                f"{cls.__module__}.{cls.__name__}.{name}"
                for name in secrets
                if name in fields and not fields[name].write_only
            ]
        self.assertEqual(sorted(exposed), [], "Encrypted fields readable through the API (D38): make them write_only")
