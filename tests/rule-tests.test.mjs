// Tests of run-rule-tests.py and the rule tests of templates/tests/.
// Run on Linux and Windows by .github/workflows/test.yml; locally: node --test tests/rule-tests.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { commentsProject, djangoPython, makeProject, scripts, write } from './helpers.mjs';

/**
 * A small Django project as bartolomeo was before its standardization: everything for the staff
 * (no IsClient, no PublicReadOnly), a password in a plain CharField, a document named from the
 * client's data, no config/settings/test.py and a SECRET_KEY without a default.
 */
function miniDjango({ secrets = 'plain', clientArea = false } = {}) {
  const field = secrets === 'plain' ? 'models.CharField(max_length=100, blank=True)' : 'EncryptedTextField(blank=True)';
  return makeProject({
    'django/manage.py': [
      'import os, sys',
      'os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.dev")',
      'from django.core.management import execute_from_command_line',
      'execute_from_command_line(sys.argv)',
      '',
    ].join('\n'),
    'django/config/__init__.py': '',
    'django/config/settings/__init__.py': '',
    'django/config/settings/base.py': [
      'from decouple import config',
      'SECRET_KEY = config("SECRET_KEY")',
      'INSTALLED_APPS = ["django.contrib.contenttypes", "django.contrib.auth", "rest_framework", "common", "apps.shop"]',
      'ROOT_URLCONF = "config.urls"',
      'DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"',
      'USE_TZ = True',
      '',
    ].join('\n'),
    'django/config/urls.py': [
      'from django.urls import path',
      'from apps.shop.views import ShopView',
      'urlpatterns = [path("api/shop/", ShopView.as_view())]',
      '',
    ].join('\n'),
    'django/common/__init__.py': '',
    'django/common/fields.py': 'from django.db import models\n\n\nclass EncryptedTextField(models.TextField):\n    pass\n',
    'django/common/permissions.py': [
      'from rest_framework.permissions import BasePermission',
      '',
      '',
      'class IsStaff(BasePermission):',
      '    def has_permission(self, request, view):',
      '        return bool(request.user and (request.user.is_staff or request.user.is_superuser))',
      ...(clientArea
        ? ['', '', 'class IsClient(BasePermission):', '    def has_permission(self, request, view):', '        return bool(request.user and request.user.is_authenticated)']
        : []),
      '',
    ].join('\n'),
    'django/apps/__init__.py': '',
    'django/apps/shop/__init__.py': '',
    'django/apps/shop/models.py': [
      'from django.db import models',
      '',
      'from common.fields import EncryptedTextField  # noqa: F401',
      '',
      '',
      'def customer_file_name(instance, filename):',
      '    return f"docs/{instance.customer}.pdf"',
      '',
      '',
      'class Supplier(models.Model):',
      '    customer = models.CharField(max_length=100)',
      `    ftp_password = ${field}`,
      '    contract = models.FileField(upload_to=customer_file_name, blank=True)',
      '',
    ].join('\n'),
    'django/apps/shop/views.py': [
      'from rest_framework.views import APIView',
      '',
      'from common.permissions import IsStaff',
      '',
      '',
      'class ShopView(APIView):',
      '    permission_classes = [IsStaff]',
      '',
    ].join('\n'),
  });
}

function ruleTests(root, args) {
  return spawnSync(djangoPython, [path.join(scripts, 'run-rule-tests.py'), path.join(root, 'django'), ...args], { encoding: 'utf8' });
}

test('test_dependencies: an app imports only the apps of the layers below it (D02)', { skip: !djangoPython && 'no Python with Django, DRF and python-decouple' }, () => {
  const root = miniDjango();
  const template = readFileSync(path.resolve(import.meta.dirname, '..', 'templates', 'tests', 'test_dependencies.py'), 'utf8');
  for (const app of ['billing', 'crm']) {
    write(root, `django/apps/${app}/__init__.py`, '');
    write(root, `django/apps/${app}/apps.py`, `from django.apps import AppConfig\n\n\nclass ${app}Config(AppConfig):\n    name = "apps.${app}"\n`);
  }
  write(root, 'django/apps/shop/apps.py', 'from django.apps import AppConfig\n\n\nclass ShopConfig(AppConfig):\n    name = "apps.shop"\n');
  write(root, 'django/apps/billing/services.py', 'from apps.shop.models import Supplier  # noqa: F401\n');
  write(root, 'django/apps/crm/services.py', 'from django.apps import apps\n\nSupplier = apps.get_model("shop.Supplier")\n');
  write(root, 'django/common/tests/__init__.py', '');
  write(root, 'django/config/settings/layers.py', 'from pathlib import Path\n\nfrom .base import *  # noqa: F403\n\nBASE_DIR = Path(__file__).resolve().parent.parent.parent\n');
  const run = (layers) => {
    write(root, 'django/common/tests/test_dependencies.py', template.replace('LAYERS: list[set[str]] = []', `LAYERS: list[set[str]] = ${layers}`));
    const res = spawnSync(djangoPython, [path.join(root, 'django', 'manage.py'), 'test', 'common.tests.test_dependencies', '--settings=config.settings.layers'], {
      cwd: path.join(root, 'django'), encoding: 'utf8', // No .pyc: the test file is rewritten within the same second with the same size.
      env: { ...process.env, SECRET_KEY: 'not-a-real-key-for-the-test', PYTHONDONTWRITEBYTECODE: '1' },
    });
    return res.stdout + res.stderr;
  };
  // The path separator is doubled in the output on Windows (repr of a string): [\\/]+ in the patterns.
  // No layers: no app imports another app, as before the layers existed.
  let out = run('[]');
  assert.match(out, /FAILED/, out);
  assert.match(out, /billing[\\/]+services\.py: apps\.shop\.models/);
  assert.match(out, /crm[\\/]+services\.py: apps\.shop\.Supplier/);
  // shop below billing: billing may import it; crm is not listed, so its dynamic lookup still fails.
  out = run('[{"apps.shop"}, {"apps.billing"}]');
  assert.doesNotMatch(out, /billing[\\/]+services\.py/);
  assert.match(out, /crm[\\/]+services\.py: apps\.shop\.Supplier/);
  // Both above shop: green. The same layer or the wrong direction: red again.
  assert.match(run('[{"apps.shop"}, {"apps.billing", "apps.crm"}]'), /\nOK/);
  assert.match(run('[{"apps.shop", "apps.billing"}, {"apps.crm"}]'), /billing[\\/]+services\.py: apps\.shop\.models/);
  assert.match(run('[{"apps.billing", "apps.crm"}, {"apps.shop"}]'), /FAILED/);
  // An app listed twice or one that does not exist is a mistake in the list.
  assert.match(run('[{"apps.shop"}, {"apps.shop", "apps.billing", "apps.crm"}]'), /more than one layer/);
  assert.match(run('[{"apps.shop"}, {"apps.billing", "apps.crm", "apps.ghost"}]'), /does not exist/);
});

test('run-rule-tests runs the rule tests on a project without test settings and without .env (B-2)', { skip: !djangoPython && 'no Python with Django, DRF and python-decouple' }, () => {
  const root = miniDjango();
  const res = ruleTests(root, ['--only', 'test_permissions', 'test_client_viewsets', 'test_permission_classes', 'test_secret_fields', 'test_personal_files']);
  assert.match(res.stdout, /settings: throwaway settings on config\.settings\.base/, res.stdout + res.stderr);
  // The project is untouched: no settings file, no test copied.
  assert.ok(!existsSync(path.join(root, 'django', 'config', 'settings', 'test.py')));
  assert.ok(!existsSync(path.join(root, 'django', 'common', 'tests')));
  assert.match(res.stdout, /^PASS test_permissions\.py/m);
  // B-1: no IsClient: a clear failure that names the flag, not an ImportError at load time.
  assert.match(res.stdout, /^FAIL test_client_viewsets\.py: .*NO_CLIENT_AREA = True/m);
  assert.match(res.stdout, /^FAIL test_permission_classes\.py: .*(NO_CLIENT_AREA|NO_PUBLIC_PAGES) = True/m);
  // B-3: the password in clear text and the document named from the client's data are found.
  assert.match(res.stdout, /^FAIL test_secret_fields\.py: Secrets stored in clear text .*shop\.Supplier\.ftp_password/m);
  assert.match(res.stdout, /^FAIL test_personal_files\.py: .*shop\.Supplier\.contract: no RandomName/m);
  assert.equal(res.status, 1);
});

test('rule tests skip with the reason when the project declares it has no client area (B-1)', { skip: !djangoPython && 'no Python with Django, DRF and python-decouple' }, () => {
  // The copy in the project carries the flag: here a copy of the plugin's test with the flag set.
  const root = miniDjango({ secrets: 'encrypted' });
  const templates = path.resolve(import.meta.dirname, '..', 'templates', 'tests');
  write(root, 'django/common/tests/__init__.py', '');
  for (const name of ['test_client_viewsets.py', 'test_permission_classes.py']) {
    const text = readFileSync(path.join(templates, name), 'utf8').replace('NO_CLIENT_AREA = False', 'NO_CLIENT_AREA = True').replace('NO_PUBLIC_PAGES = False', 'NO_PUBLIC_PAGES = True');
    write(root, `django/common/tests/${name}`, text);
  }
  write(root, 'django/config/settings/test.py', 'import os\nos.environ.setdefault("SECRET_KEY", "x" * 50)\nfrom .base import *  # noqa\nDATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}}\n');
  const res = spawnSync(djangoPython, ['manage.py', 'test', 'common.tests', '--settings=config.settings.test', '-v', '2'], { cwd: path.join(root, 'django'), encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stderr, /skipped 'no client area in this project \(NO_CLIENT_AREA = True/);
  assert.match(res.stderr, /test_only_staff_and_superuser_pass .*ok/);
  // With the secret encrypted, test_secret_fields passes on the same project.
  const secrets = ruleTests(root, ['--only', 'test_secret_fields']);
  assert.match(secrets.stdout, /^PASS test_secret_fields\.py/m, secrets.stdout);
});

const POSTGRES_ONLY = [
  'class PostgresOnly(migrations.SeparateDatabaseAndState):',
  '    def database_forwards(self, app_label, schema_editor, from_state, to_state):',
  '        if schema_editor.connection.vendor == "postgresql":',
  '            super().database_forwards(app_label, schema_editor, from_state, to_state)',
  '',
  '    def database_backwards(self, app_label, schema_editor, from_state, to_state):',
  '        if schema_editor.connection.vendor == "postgresql":',
  '            super().database_backwards(app_label, schema_editor, from_state, to_state)',
  '',
].join('\n');

test('D62: on SQLite a comments migration rebuilds the table and drops a column kept for the rollback, unless it updates only the state', { skip: djangoPython ? false : 'needs a Python with Django' }, () => {
  // 0002 removes "old_code" from the model state only (P11: the column stays one release).
  const models = 'from django.db import models\n\n\nclass Customer(models.Model):\n    name = models.CharField(max_length=50, db_comment="Name on the invoices")\n';
  const m1 = 'from django.db import migrations, models\n\n\nclass Migration(migrations.Migration):\n    initial = True\n    dependencies = []\n    operations = [migrations.CreateModel(name="Customer", fields=[("id", models.BigAutoField(primary_key=True)), ("name", models.CharField(max_length=50)), ("old_code", models.CharField(max_length=10, null=True))])]\n';
  const m2 = 'from django.db import migrations\n\n\nclass Migration(migrations.Migration):\n    dependencies = [("shop", "0001_initial")]\n    operations = [migrations.SeparateDatabaseAndState(state_operations=[migrations.RemoveField("customer", "old_code")])]\n';
  const ops = 'OPERATIONS = [migrations.AlterField("customer", "name", models.CharField(max_length=50, db_comment="Name on the invoices"))]\n';
  const plain = `from django.db import migrations, models\n\n${ops}\n\nclass Migration(migrations.Migration):\n    dependencies = [("shop", "0002_drop_old_code_state")]\n    operations = OPERATIONS\n`;
  const guarded = `from django.db import migrations, models\n\n${ops}\n\n${POSTGRES_ONLY}\n\nclass Migration(migrations.Migration):\n    dependencies = [("shop", "0002_drop_old_code_state")]\n    operations = [PostgresOnly(state_operations=OPERATIONS, database_operations=OPERATIONS)]\n`;
  const columns = 'import sqlite3, sys; print(",".join(r[1] for r in sqlite3.connect(sys.argv[1]).execute("PRAGMA table_info(shop_customer)")))';
  const migrate = (root) => {
    const res = spawnSync(djangoPython, ['manage.py', 'migrate', '--noinput'], { cwd: path.join(root, 'django'), encoding: 'utf8' });
    assert.equal(res.status, 0, res.stdout + res.stderr);
    return spawnSync(djangoPython, ['-c', columns, path.join(root, 'django', 'db.sqlite3')], { encoding: 'utf8' }).stdout.trim();
  };
  const sqlmigrate = (root) => spawnSync(djangoPython, ['manage.py', 'sqlmigrate', 'shop', '0003_db_comments'], { cwd: path.join(root, 'django'), encoding: 'utf8' }).stdout;
  // The migration generated by Django: the table is rebuilt and old_code is gone.
  const lost = commentsProject(models, { '0001_initial': m1, '0002_drop_old_code_state': m2, '0003_db_comments': plain });
  assert.match(sqlmigrate(lost), /new__shop_customer/);
  assert.equal(migrate(lost), 'id,name');
  // With PostgresOnly: no SQL on SQLite (the guard test of D62), old_code stays.
  const kept = commentsProject(models, { '0001_initial': m1, '0002_drop_old_code_state': m2, '0003_db_comments': guarded });
  assert.deepEqual(sqlmigrate(kept).split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith('--') && !/^(BEGIN|COMMIT);$/.test(l.trim())), []);
  assert.equal(migrate(kept), 'id,name,old_code');
});

/** Writes a .mo file from a JSON catalog with the Python of the tests: no msgfmt on the runners. */
function writeMo(file, catalog) {
  const code = [
    'import json, struct, sys',
    'catalog = json.loads(sys.argv[2])',
    'catalog[""] = "Content-Type: text/plain; charset=UTF-8\\nPlural-Forms: nplurals=2; plural=(n != 1);\\n"',
    'keys = sorted(catalog)',
    'ids = [k.encode("utf-8") for k in keys]',
    'strs = [catalog[k].encode("utf-8") for k in keys]',
    'n = len(keys)',
    'offset = 7 * 4 + 16 * n',
    'table_ids, table_strs, data = [], [], b""',
    'for blob in ids:',
    '    table_ids.append((len(blob), offset + len(data)))',
    '    data += blob + b"\\0"',
    'for blob in strs:',
    '    table_strs.append((len(blob), offset + len(data)))',
    '    data += blob + b"\\0"',
    'out = struct.pack("<7I", 0x950412DE, 0, n, 28, 28 + 8 * n, 0, 0)',
    'for length, position in table_ids + table_strs:',
    '    out += struct.pack("<2I", length, position)',
    'open(sys.argv[1], "wb").write(out + data)',
  ].join('\n');
  const res = spawnSync(djangoPython, ['-c', code, file, JSON.stringify(catalog)], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
}

test('test_compiled_messages: a .mo that no longer says what its .po says fails, without msgfmt (G02, B-35 of bartolomeo)', { skip: !djangoPython && 'no Python with Django, DRF and python-decouple' }, () => {
  const root = miniDjango();
  const base = path.join(root, 'django', 'config', 'settings', 'base.py');
  write(root, 'django/config/settings/base.py', `${readFileSync(base, 'utf8')}from pathlib import Path\nBASE_DIR = Path(__file__).resolve().parent.parent.parent\n`);
  const po = (saved) => [
    'msgid ""', 'msgstr ""', '"Content-Type: text/plain; charset=UTF-8\\n"', '',
    '#: apps/shop/views.py:3', 'msgid "Saved"', `msgstr "${saved}"`, '',
    'msgctxt "button"', 'msgid "Close"', 'msgstr "Chiudi"', '',
    'msgid "%(n)s item"', 'msgid_plural "%(n)s items"', 'msgstr[0] "%(n)s voce"', 'msgstr[1] "%(n)s voci"', '',
    'msgid "A long text "', '"on two lines"', 'msgstr ""', '"Un testo lungo "', '"su due righe"', '',
    '#, fuzzy', 'msgid "Draft"', 'msgstr "Bozza?"', '',
    'msgid "Not translated yet"', 'msgstr ""', '',
    '#~ msgid "Old"', '#~ msgstr "Vecchio"', '',
  ].join('\n');
  const run = () => ruleTests(root, ['--only', 'test_compiled_messages']);
  // No .mo committed: the project compiles the messages in the image, the test is skipped.
  write(root, 'django/locale/it/LC_MESSAGES/django.po', po('Salvato'));
  let res = run();
  assert.doesNotMatch(res.stdout, /^FAIL test_compiled_messages\.py/m, res.stdout + res.stderr);
  // A .mo with the same entries: fuzzy, empty and obsolete entries are not in it, as msgfmt does.
  const mo = path.join(root, 'django', 'locale', 'it', 'LC_MESSAGES', 'django.mo');
  writeMo(mo, {
    Saved: 'Salvato',
    'button\u0004Close': 'Chiudi',
    '%(n)s item\u0000%(n)s items': '%(n)s voce\u0000%(n)s voci',
    'A long text on two lines': 'Un testo lungo su due righe',
  });
  res = run();
  assert.match(res.stdout, /^PASS test_compiled_messages\.py/m, res.stdout + res.stderr);
  // The .po changes and nobody runs compilemessages: the test names the entry.
  write(root, 'django/locale/it/LC_MESSAGES/django.po', po('Salvato.'));
  res = run();
  assert.match(res.stdout, /^FAIL test_compiled_messages\.py: .*'Saved' differs between the \.po and the \.mo/m, res.stdout + res.stderr);
  // A second language without its .mo is a missing file, not a skip.
  write(root, 'django/locale/it/LC_MESSAGES/django.po', po('Salvato'));
  write(root, 'django/locale/de/LC_MESSAGES/django.po', po('Gespeichert'));
  res = run();
  assert.match(res.stdout, /^FAIL test_compiled_messages\.py: .*de\/LC_MESSAGES\/django\.po: the \.mo file is missing/m, res.stdout + res.stderr);
});
