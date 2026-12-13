"""Rule U23: the groups of a long form are one list in the serializer, and every field is in one group.

Copied from fmc-standards (templates/tests/). A serializer that declares Meta.form_groups, a tuple of
(key, label, fields) in display order, must place each writable field in exactly one group and name
only fields that exist; the backend exposes it in the OPTIONS metadata as
"form_groups": [{"key", "label", "fields"}], next to "actions".

A run that finds no serializer with form_groups fails: a test that checks nothing would stay green
forever. A project without long forms sets NO_LONG_FORMS = True, with the reason in PROGETTO.md.
"""

import importlib
import pkgutil
from collections import Counter

from django.apps import apps
from django.test import SimpleTestCase
from rest_framework import serializers

# True only for a project without long forms (reason in PROGETTO.md, Scelte e deroghe).
NO_LONG_FORMS = False


def load_serializer_modules():
    """Import every serializers module of the project's apps, so their classes are registered."""
    for config in apps.get_app_configs():
        if not config.name.startswith(("apps.", "common")):
            continue
        package = importlib.import_module(config.name)
        for module in pkgutil.walk_packages(package.__path__, config.name + "."):
            # apps.x.serializers, and also the modules of a serializers package (apps.x.serializers.y).
            if "serializers" in module.name.split(".")[1:]:
                importlib.import_module(module.name)


def all_serializers(base=serializers.Serializer):
    for cls in base.__subclasses__():
        yield cls
        yield from all_serializers(cls)


class FieldGroupsTest(SimpleTestCase):
    def test_each_field_is_in_one_group(self):
        load_serializer_modules()
        problems = []
        checked = []
        for cls in set(all_serializers()):
            groups = getattr(getattr(cls, "Meta", None), "form_groups", None)
            if groups is None or not cls.__module__.startswith(("apps.", "common")):
                continue
            name = f"{cls.__module__}.{cls.__name__}"
            checked.append(name)
            fields = cls().fields
            counts = Counter(field for _key, _label, fields in groups for field in fields)
            problems += [f"{name}: {field} is in {n} groups" for field, n in counts.items() if n > 1]
            problems += [f"{name}: {field} is not a field of the serializer" for field in counts if field not in fields]
            problems += [
                f"{name}: {field} is in no group"
                for field, spec in fields.items()
                if not spec.read_only and field not in counts
            ]
        print(f"U23: {len(checked)} serializers with Meta.form_groups checked")
        if not NO_LONG_FORMS:
            self.assertTrue(
                checked,
                "No serializer with Meta.form_groups found (U23): the test checked nothing. Long forms declare their groups; a project without long forms sets NO_LONG_FORMS = True",
            )
        self.assertEqual(sorted(problems), [], "Meta.form_groups must place every writable field in one group (U23)")
