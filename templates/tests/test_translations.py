"""Rule G02: every string of the interface is translated.

Copied from fmc-standards (templates/tests/). Fails when a .po file has an empty or fuzzy
translation, which would show English text on the Italian site (or the other way round).
The source language of the backend is English (G02): its .po files may keep msgstr empty,
because Django shows the msgid, so they are not checked.
"""

from pathlib import Path

from django.conf import settings
from django.test import SimpleTestCase


SOURCE_LANGUAGE = "en"


class TranslationsTest(SimpleTestCase):
    def test_no_empty_or_fuzzy_translations(self):
        problems = []
        for po in Path(settings.BASE_DIR, "locale").rglob("*.po"):
            language = po.relative_to(Path(settings.BASE_DIR, "locale")).parts[0]
            if language.split("_")[0].lower() == SOURCE_LANGUAGE:
                continue
            entries = po.read_text(encoding="utf-8").split("\n\n")[1:]  # the first block is the header
            for entry in entries:
                lines = entry.strip().splitlines()
                if not lines or all(line.startswith("#~") for line in lines):
                    continue  # obsolete entry
                msgid = next((line for line in lines if line.startswith("msgid ")), "")
                if any(line.startswith("#,") and "fuzzy" in line for line in lines):
                    problems.append(f"{po.name}: fuzzy {msgid}")
                    continue
                msgstr_index = next((i for i, line in enumerate(lines) if line.startswith("msgstr")), None)
                if msgstr_index is None:
                    continue
                value = lines[msgstr_index].split(" ", 1)[1] + "".join(lines[msgstr_index + 1 :])
                if value.replace('"', "").strip() == "":
                    problems.append(f"{po.name}: empty {msgid}")
        self.assertEqual(problems, [], "Untranslated strings (G02): run makemessages, translate, compilemessages")
