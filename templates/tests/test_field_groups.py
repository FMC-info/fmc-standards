"""Rule U23: the groups of a long form are one list in the serializer, and every field is in one group.

Copied from fmc-standards (templates/tests/). A serializer that declares Meta.field_groups, a list of
{"title": ..., "fields": [...]} in display order, must place each writable field in exactly one
group and name only fields that exist; the backend exposes the list in the OPTIONS metadata.
"""

import importlib
import pkgutil
from collections import Counter

from django.apps import apps
from django.test import SimpleTestCase
from rest_framework import serializers


def load_serializer_modules():
    """Import every serializers module of the project's apps, so their classes are registered."""
    for config in apps.get_app_configs():
        if not config.name.startswith(("apps.", "common")):
            continue
        package = importlib.import_module(config.name)
        for module in pkgutil.walk_packages(package.__path__, config.name + "."):
            if module.name.rsplit(".", 1)[-1] == "serializers":
                importlib.import_module(module.name)


def all_serializers(base=serializers.Serializer):
    for cls in base.__subclasses__():
        yield cls
        yield from all_serializers(cls)


class FieldGroupsTest(SimpleTestCase):
    def test_each_field_is_in_one_group(self):
        load_serializer_modules()
        problems = []
        for cls in set(all_serializers()):
            groups = getattr(getattr(cls, "Meta", None), "field_groups", None)
            if groups is None or not cls.__module__.startswith(("apps.", "common")):
                continue
            name = f"{cls.__module__}.{cls.__name__}"
            fields = cls().fields
            counts = Counter(field for group in groups for field in group["fields"])
            problems += [f"{name}: {field} is in {n} groups" for field, n in counts.items() if n > 1]
            problems += [f"{name}: {field} is not a field of the serializer" for field in counts if field not in fields]
            problems += [
                f"{name}: {field} is in no group"
                for field, spec in fields.items()
                if not spec.read_only and field not in counts
            ]
        self.assertEqual(sorted(problems), [], "Meta.field_groups must place every writable field in one group (U23)")
