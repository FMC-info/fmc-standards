"""Rule G02: the committed .mo files say what the .po files say.

Copied from fmc-standards (templates/tests/). A .po changed without compilemessages leaves the
old text (or the English one) on the site while the .po looks right. The test reads the .po and
the .mo itself, without msgfmt: it runs the same on Windows, on Linux and in the CI.
A project that compiles the .mo files only in the image has none committed: the test is skipped.
"""

import ast
import gettext
from pathlib import Path

from django.conf import settings
from django.test import SimpleTestCase

CONTEXT_SEPARATOR = "\x04"


def _text(lines):
    """The value of a msgid or msgstr: the quoted pieces of its lines, joined."""
    return "".join(
        ast.literal_eval(line[line.index('"') :]) for line in lines if '"' in line
    )


def po_catalog(path):
    """What msgfmt would write in the .mo: translated entries, not fuzzy and not obsolete."""
    catalog = {}
    for block in path.read_text(encoding="utf-8").split("\n\n"):
        lines = [
            line
            for line in block.strip().splitlines()
            if line and not line.startswith("#~")
        ]
        if any(line.startswith("#,") and "fuzzy" in line for line in lines):
            continue
        fields, current = {}, None
        for line in lines:
            if line.startswith("#"):
                continue
            if line.startswith('"'):
                if current is not None:
                    fields[current].append(line)
                continue
            current = line.split(" ", 1)[0]
            fields[current] = [line]
        if "msgid" not in fields:
            continue
        msgid = _text(fields["msgid"])
        if msgid == "":
            continue  # the header
        key = (
            _text(fields["msgctxt"]) + CONTEXT_SEPARATOR + msgid
            if "msgctxt" in fields
            else msgid
        )
        if "msgid_plural" in fields:
            forms = {
                int(name[7:-1]): _text(value)
                for name, value in fields.items()
                if name.startswith("msgstr[")
            }
            if forms.get(0, "") == "":
                continue
            for index, value in forms.items():
                catalog[(key, index)] = value
        else:
            value = _text(fields.get("msgstr", []))
            if value != "":
                catalog[key] = value
    return catalog


def mo_catalog(path):
    with path.open("rb") as handle:
        catalog = dict(gettext.GNUTranslations(handle)._catalog)
    catalog.pop("", None)
    return catalog


class CompiledMessagesTest(SimpleTestCase):
    def test_every_mo_file_matches_its_po_file(self):
        locale = Path(settings.BASE_DIR, "locale")
        pairs = [(po, po.with_suffix(".mo")) for po in sorted(locale.rglob("*.po"))]
        if not any(mo.exists() for _, mo in pairs):
            self.skipTest(
                "No .mo file is committed: this project compiles the messages in the image"
            )
        problems = []
        for po, mo in pairs:
            name = po.relative_to(locale).as_posix()
            if not mo.exists():
                problems.append(f"{name}: the .mo file is missing")
                continue
            expected, compiled = po_catalog(po), mo_catalog(mo)
            for key in sorted(set(expected) | set(compiled), key=str):
                if expected.get(key) != compiled.get(key):
                    problems.append(
                        f"{name}: {key!r} differs between the .po and the .mo"
                    )
        self.assertEqual(
            problems[:20],
            [],
            "The .mo files are out of date (G02): run compilemessages and commit them",
        )
