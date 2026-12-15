"""Rule D27: files with personal data are saved with a random name.

Copied from fmc-standards (templates/tests/). The name of an uploaded file can hold a name and a
surname ("Mario-Rossi.jpg", or a name built from the client's data) and the files of /media/ have a
public address: a file field uses RandomName as upload_to (common/utils/files.py), so no name chosen
by the user or taken from the data reaches the disk or the URL.

Every FileField and ImageField of the project's apps is checked, not only those listed in
gdpr_sensitive_fields: whether a file can hold personal data is decided field by field, and a field
without RandomName that never does (the company logo) goes in EXEMPT with the reason. A field in
gdpr_sensitive_fields cannot be exempted.

A run that finds no file field fails: a test that checks nothing would stay green forever. A project
without uploads sets NO_UPLOADS = True, with the reason in PROGETTO.md.
"""

from django.apps import apps
from django.db.models import FileField
from django.test import SimpleTestCase

# True only for a project without uploaded files (reason in PROGETTO.md, Scelte e deroghe).
NO_UPLOADS = False

# "app_label.ModelName.field": "reason" (only fields that never hold personal data).
EXEMPT: dict[str, str] = {}


def file_fields():
    for config in apps.get_app_configs():
        if not config.name.startswith("apps."):
            continue
        for model in config.get_models():
            personal = set(getattr(model, "gdpr_sensitive_fields", ()))
            for field in model._meta.get_fields():
                if isinstance(field, FileField):
                    yield f"{model._meta.label}.{field.name}", field, field.name in personal


class PersonalFilesTest(SimpleTestCase):
    def test_file_fields_have_random_names(self):
        fields = list(file_fields())
        if NO_UPLOADS:
            self.skipTest("no uploaded files in this project (NO_UPLOADS = True, reason in PROGETTO.md)")
        self.assertTrue(
            fields,
            "No FileField or ImageField found (D27): the test checked nothing. "
            "A project without uploads sets NO_UPLOADS = True, with the reason in PROGETTO.md",
        )
        problems = []
        for name, field, personal in fields:
            if type(field.upload_to).__name__ == "RandomName":
                continue
            if personal:
                problems.append(f"{name}: in gdpr_sensitive_fields, it needs RandomName")
            elif name not in EXEMPT:
                problems.append(
                    f"{name}: no RandomName; if it never holds personal data, list it in EXEMPT with the reason"
                )
        self.assertEqual(sorted(problems), [], "File fields without a random name (D27): use RandomName")
