"""Rule D38: secrets stored in the database are encrypted and never readable through the API.

Copied from fmc-standards (templates/tests/). Every model field built on EncryptedTextField
(common/fields.py) must be write-only in every ModelSerializer that lists it, so a password or
token can be set from the management pages but never read back.
"""

import importlib
import pkgutil

from django.apps import apps
from django.test import SimpleTestCase
from rest_framework import serializers


def encrypted_fields(model) -> set[str]:
    return {field.name for field in model._meta.get_fields() if type(field).__name__ == "EncryptedTextField"}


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
