"""Rule D27: files with personal data are saved with a random name.

Copied from fmc-standards (templates/tests/). The name of an uploaded file can hold a name and a
surname ("Mario-Rossi.jpg") and the files of /media/ have a public address: a file field listed in
gdpr_sensitive_fields (a photo of a person, a document) must use RandomName as upload_to
(common/utils/files.py), so the original name never reaches the disk or the URL.
EXEMPT lists the fields left out on purpose, each with its reason.
"""

from django.apps import apps
from django.db.models import FileField
from django.test import SimpleTestCase

# "app_label.ModelName.field": "reason".
EXEMPT: dict[str, str] = {}


class PersonalFilesTest(SimpleTestCase):
    def test_personal_files_have_random_names(self):
        problems = []
        for config in apps.get_app_configs():
            if not config.name.startswith("apps."):
                continue
            for model in config.get_models():
                personal = set(getattr(model, "gdpr_sensitive_fields", ()))
                for field in model._meta.get_fields():
                    if not isinstance(field, FileField) or field.name not in personal:
                        continue
                    name = f"{model._meta.label}.{field.name}"
                    if type(field.upload_to).__name__ != "RandomName" and name not in EXEMPT:
                        problems.append(name)
        self.assertEqual(sorted(problems), [], "Files with personal data without a random name (D27): use RandomName")
