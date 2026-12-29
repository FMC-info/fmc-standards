// Tests of check-rules.mjs.
// Run on Linux and Windows by .github/workflows/test.yml; locally: node --test tests/check-rules.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkRules, makeProject, scripts, today, write } from './helpers.mjs';

const rulesOf = (report) => report.findings.map((f) => `${f.rule}:${f.file}`);

test('check-rules: no G01 in migrations, still in tests; one line per finding even for a file named twice (B-6, B-7)', () => {
  const root = makeProject({
    'django/apps/storico/migrations/0003_storico_cliente.py': 'operations = [("cliente_storico", 1)]\n',
    'django/apps/storico/tests/test_views.py': 'def test_salva_cliente():\n    pass\n',
  });
  const { report } = checkRules(root, ['--all']);
  assert.deepEqual(report.findings.filter((f) => f.rule === 'G01').map((f) => f.file), ['django/apps/storico/tests/test_views.py']);
  // The same file twice on the command line (or ./ and a full path): every finding once.
  // Two findings of one rule on one line (the case seen in bartolomeo): one line, not two identical ones.
  write(root, 'angular/src/app/x.ts', 'export function listaClienti(a: Date, b: Date) {\n  return [a.toISOString().slice(0, 10), b.toISOString().slice(0, 10)];\n}\n');
  const file = 'angular/src/app/x.ts';
  const twice = checkRules(root, [file, `./${file}`, path.join(root, file)]).report;
  const lines = twice.findings.map((f) => `${f.file}:${f.line}:${f.rule}`);
  assert.equal(lines.length, new Set(lines).size, lines.join('\n'));
  assert.ok(lines.includes('angular/src/app/x.ts:1:G01') && lines.includes('angular/src/app/x.ts:2:D07'), lines.join('\n'));
  assert.equal(twice.checked, 1);
});

test('check-rules: "today" in one way, no shortcuts on tracked models, test dates in 2099 (D07, L30, Q27)', () => {
  const year = new Date().getFullYear();
  const root = makeProject({
    'django/apps/shop/signals.py': 'track_model(\n    DOMAIN,\n    Order,\n    fields=FIELDS,\n)\ntrack_model(DOMAIN, Customer)\n',
    'django/apps/shop/services.py': [
      'def run(rows):',
      '    a = date.today()',
      '    b = datetime.now()',
      '    c = datetime.now(tz=timezone.utc)',
      '    d = timezone.now().date()',
      '    e = timezone.localdate()',
      '    Order.objects.bulk_create(rows)',
      '    Note.objects.bulk_create(rows)',
      '    Customer.objects.filter(active=False).delete()',
      '    with bulk_operation(DOMAIN, "import"):',
      '        Order.objects.bulk_update(rows, ["x"])',
      '        Customer.objects.filter(a=1).update(b=2)',
      '    Order.objects.filter(pk=1).update(x=1)',
      '    # date.today() in a comment',
      '',
    ].join('\n'),
    'django/apps/shop/tests/test_orders.py': `X = date(${year + 1}, 5, 1)\nY = date(2099, 1, 1)\nZ = "${year + 3}-12-31"\nW = "2020-01-01"\n# "${year + 1}-01-01" in a comment\nV = Order.objects.bulk_create([])\nU = datetime(${year - 1}, 12, 31)\n`,
    'django/apps/shop/migrations/0002_x.py': 'X = datetime.datetime.now()\n',
    'angular/src/app/x.ts': 'export const a = new Date().toISOString().slice(0, 10);\nexport const b = new Date().toISOString();\nexport const c = Date.now();\n',
    'angular/src/app/core/utils/dates.ts': 'export const today = () => new Date();\n',
    'angular/src/app/x.spec.ts': `const a = '${year + 2}-03-01';\nconst b = new Date(${year + 1}, 0, 1);\nconst c = '2099-01-01';\nconst d = new Date();\nconst e = new Date(${year - 1}, 11, 31);\n`,
  });
  const { report } = checkRules(root, ['--all']);
  const found = report.findings.filter((f) => ['D07', 'L30', 'Q27'].includes(f.rule)).map((f) => `${f.level}:${f.rule}:${f.file.split('/').pop()}:${f.line}`).sort();
  assert.deepEqual(found, [
    // date.today() and datetime.now() (lines 2 and 3) are ruff's, with the DTZ rules (X54).
    'error:D07:services.py:5',
    'error:D07:x.ts:1',
    'error:L30:services.py:7',
    'error:Q27:test_orders.py:1',
    'error:Q27:test_orders.py:3',
    'error:Q27:x.spec.ts:1',
    'error:Q27:x.spec.ts:2',
    'warning:D07:x.ts:1',
    'warning:D07:x.ts:2',
    'warning:L30:services.py:13',
    'warning:L30:services.py:9',
  ]);
});

test('check-rules finds Italian names and the other fixed-pattern violations', () => {
  const root = makeProject({ 'django/manage.py': '' });
  write(root, 'django/apps/crm/services.py', 'def calcola_totale(importo_fattura):\n    return importo_fattura\n');
  write(root, 'django/apps/crm/api/serializers.py', 'class S:\n    class Meta:\n        fields = "__all__"\n');
  write(root, 'django/apps/crm/views.py', 'import os\nKEY = os.environ["KEY"]\n');
  write(root, 'angular/src/app/features/crm/crm.ts', "import { x } from '../shared/x';\nlet nomeCliente: any = 1;\n");
  write(root, 'angular/src/app/features/crm/crm.html', '<button (click)="go()">Vai</button>\n');
  write(root, 'angular/src/app/features/crm/crm.scss', '.card { color: #ff0000; }\n');
  write(root, 'angular/src/index.html', '<script src="https://cdn.example.com/x.js"></script>\n<link rel="preconnect" href="https://fonts.example.com">\n<link href="//fonts.example.com/css2?family=Inter" rel="stylesheet">\n<link rel="preload" as="font" href="fonts/inter.woff2" crossorigin>\n<link rel="canonical" href="https://demo.example/">\n');
  const { status, report } = checkRules(root);
  assert.equal(status, 1);
  const found = rulesOf(report);
  // S08: the two links to another domain, not the font of the site nor the canonical link.
  assert.deepEqual(report.findings.filter((f) => f.rule === 'S08').map((f) => f.line), [2, 3]);
  for (const expected of [
    'G01:django/apps/crm/services.py',
    'D13:django/apps/crm/api/serializers.py',
    'E03:django/apps/crm/views.py',
    'G01:angular/src/app/features/crm/crm.ts',
    'S04:angular/src/app/features/crm/crm.scss',
    'S02:angular/src/app/features/crm/crm.scss',
    'I02:angular/src/index.html',
  ]) {
    assert.ok(found.includes(expected), `missing ${expected} in ${found.join(', ')}`);
  }
});

test('check-rules blocks tests that skip in silence on a database condition (D56)', () => {
  const root = makeProject({ 'django/manage.py': '' });
  write(root, 'django/apps/crm/tests/test_numbers.py', [
    'from django.db import connection',
    '',
    'def test_concurrent():',
    '    if connection.vendor != "postgresql":',
    '        return',
    '    assert True',
    '',
    'def test_inline():',
    '    if not connection.features.has_select_for_update: return',
    '',
  ].join('\n'));
  write(root, 'django/apps/crm/tests/test_ok.py', [
    'from unittest import skipUnless',
    'from django.db import connection',
    'from django.test import TransactionTestCase, skipUnlessDBFeature',
    '',
    '@skipUnlessDBFeature("has_select_for_update")',
    'class A(TransactionTestCase):',
    '    pass',
    '',
    '@skipUnless(connection.vendor == "postgresql", "needs PostgreSQL row locks")',
    'class B(TransactionTestCase):',
    '    pass',
    '',
  ].join('\n'));
  const { status, report } = checkRules(root, ['--all']);
  const d56 = report.findings.filter((f) => f.rule === 'D56');
  assert.equal(status, 1);
  assert.deepEqual(d56.map((f) => `${f.file}:${f.line}`), ['django/apps/crm/tests/test_numbers.py:4', 'django/apps/crm/tests/test_numbers.py:9']);
});

test('check-rules warns about datetimes used in UTC (D07)', () => {
  const root = makeProject({ 'django/manage.py': '' });
  write(root, 'django/apps/crm/reports.py', 'def row(e):\n    return e.started_at.strftime("%d/%m"), e.created_at.year\n');
  write(root, 'django/apps/crm/ok.py', 'from django.utils import timezone\n\ndef row(e):\n    return timezone.localtime(e.started_at).strftime("%d/%m")\n');
  write(root, 'django/apps/crm/tests/test_x.py', 'def test_x(e):\n    assert e.started_at.year\n');
  const { status, report } = checkRules(root, ['--all']);
  const d07 = report.findings.filter((f) => f.rule === 'D07');
  assert.equal(status, 0, 'D07 is only a warning');
  // Two datetimes on the same line: one line in the report, the same message would only repeat (B-7).
  assert.deepEqual(d07.map((f) => `${f.file}:${f.line}:${f.level}`), ['django/apps/crm/reports.py:2:warning']);
});

test('check-rules warns about trusted HTML, URLs and browser storage without a reason (A20)', () => {
  const root = makeProject({ 'django/manage.py': '' });
  write(root, 'angular/src/app/x/embed.ts', "export class E {\n  url = this.s.bypassSecurityTrustResourceUrl(this.src);\n  k = localStorage.getItem('k');\n}\n");
  write(root, 'angular/src/app/x/ok.ts', "export class E {\n  // A20: only the prefixes of ALLOWED, never an address typed by a user.\n  url = this.s.bypassSecurityTrustResourceUrl(this.src);\n}\n");
  write(root, 'angular/src/app/x/x.html', '<div [innerHTML]="html"></div>\n<!-- A20: text from our own translations -->\n<p [innerHTML]="safe"></p>\n');
  write(root, 'angular/src/app/x/embed.spec.ts', "localStorage.setItem('a', '1');\n");
  const { status, report } = checkRules(root, ['--all']);
  const a20 = report.findings.filter((f) => f.rule === 'A20').map((f) => `${f.file}:${f.line}:${f.level}`);
  assert.equal(status, 0, 'A20 is only a warning');
  assert.deepEqual(a20.sort(), ['angular/src/app/x/embed.ts:2:warning', 'angular/src/app/x/embed.ts:3:warning', 'angular/src/app/x/x.html:1:warning']);
});

test('check-rules finds untranslated units in the translated XLIFF files only (G03)', () => {
  const root = makeProject({ 'django/manage.py': '' });
  const unit = (id, target) => `<trans-unit id="${id}" datatype="html"><source>Ciao</source>${target}</trans-unit>`;
  write(root, 'angular/src/locale/messages.xlf', `<xliff version="1.2"><file source-language="it">${unit('a', '')}</file></xliff>\n`);
  write(
    root,
    'angular/src/locale/messages.en.xlf',
    `<xliff version="1.2"><file source-language="it" target-language="en">\n${unit('ok', '<target>Hello</target>')}\n${unit('none', '')}\n${unit('empty', '<target></target>')}\n${unit('new', '<target state="new">Ciao</target>')}\n</file></xliff>\n`,
  );
  write(root, 'django/locale/it/LC_MESSAGES/django.xlf', '<xliff target-language="it"><trans-unit id="x"></trans-unit></xliff>\n');
  const { status, report } = checkRules(root, ['--all']);
  const g03 = report.findings.filter((f) => f.rule === 'G03');
  assert.equal(status, 1);
  assert.deepEqual(g03.map((f) => f.message).sort(), [
    'Unit "empty" without a translation.',
    'Unit "new" not translated yet (state="new").',
    'Unit "none" without a translation.',
  ]);
  assert.ok(g03.every((f) => f.file === 'angular/src/locale/messages.en.xlf'));
});

test('check-rules checks the makemessages scripts (G02)', () => {
  const root = makeProject({
    'django/create_message.cmd': '@echo off\r\nrem regenerate translations\r\npython manage.py makemessages -l en --ignore=venv\r\n',
    'django/compile.sh': '#!/bin/sh\npython manage.py makemessages -l en --no-location --no-obsolete\n',
    'django/compile.cmd': 'python manage.py makemessages -l en --no-location --no-obsolete\r\n',
    'deploy/backup.sh': '#!/bin/sh\npg_dump x\n',
  });
  const { findings } = checkRules(root, ['--all']).report;
  const g02 = findings.filter((f) => f.rule === 'G02');
  // create_message.cmd: both options missing, and no .sh twin.
  assert.deepEqual(g02.filter((f) => f.file === 'django/create_message.cmd').map((f) => f.level).sort(), ['error', 'error', 'warning']);
  assert.equal(g02.find((f) => f.file === 'django/create_message.cmd' && f.level === 'error').line, 3);
  // compile.sh and compile.cmd are a correct pair; backup.sh has nothing to do with translations.
  assert.equal(g02.filter((f) => f.file !== 'django/create_message.cmd').length, 0);
});

test('check-rules passes clean code and ignores comments, strings and declared exceptions', () => {
  const root = makeProject({ 'django/manage.py': '' });
  write(root, 'django/apps/crm/services.py', '# calcola il totale della fattura\ndef compute_total(amount):\n    return f"Totale fattura: {amount}"\n');
  write(root, 'django/config/settings/base.py', 'import os\nX = os.environ.get("X")\n');
  write(root, 'angular/src/app/shared/ui/table/table.ts', "// Eccezione A11 (dichiarata in eslint.config.js): righe dinamiche.\nimport { y } from '@shared/y';\nconst label = 'Cliente';\nlet row: any;\n");
  write(root, 'angular/src/app/shared/ui/table/table.html', '<!-- un <button> nativo -->\n<button type="button">Ok</button>\n');
  write(root, 'angular/src/app/shared/ui/table/table.scss', '.fmc-table { color: var(--brand-text); --fmc-accent: #123456; }\n');
  const { status, report } = checkRules(root);
  assert.equal(status, 0, JSON.stringify(report.findings));
  assert.equal(report.findings.length, 0, JSON.stringify(report.findings));
});

test('check-rules honours allowWords and ignore from .claude/fmc.json', () => {
  const root = makeProject({ 'django/manage.py': '', '.claude/fmc.json': JSON.stringify({ checkRules: { allowWords: ['storico'], ignore: ['django/legacy/'] } }) });
  write(root, 'django/apps/storico/models.py', 'class StoricoEntry:\n    pass\n');
  write(root, 'django/legacy/old.py', 'importo_cliente = 1\n');
  assert.equal(checkRules(root).status, 0);
});

test('check-rules checks only changed files by default, everything with --all', () => {
  const root = makeProject({ 'django/manage.py': '', 'django/apps/crm/old.py': 'importo_vecchio = 1\n' });
  write(root, 'django/apps/crm/new.py', 'amount = 1\n');
  assert.equal(checkRules(root).status, 0);
  assert.equal(checkRules(root, ['--all']).status, 1);
});

test('check-rules --json keeps a large report whole when stdout is a pipe', () => {
  // 900 findings, well over the 64 KB a pipe takes before process.exit() could cut it.
  const serializer = Array.from({ length: 900 }, (_, i) => `class S${i}:\n    fields = "__all__"\n`).join('');
  const root = makeProject({ 'django/apps/crm/serializers.py': serializer });
  const result = spawnSync(process.execPath, [path.join(scripts, 'check-rules.mjs'), '--json', '--all'], { cwd: root, encoding: 'utf8' });
  assert.ok(result.stdout.length > 65536, `only ${result.stdout.length} bytes`);
  const report = JSON.parse(result.stdout);
  assert.equal(report.findings.filter((f) => f.rule === 'D13').length, 900);
});

test('check-rules flags migrations that import project code: error when new, warning when committed (D29)', () => {
  const committedImport = [
    'from django.db import migrations',
    '',
    'from apps.storico.models import split_invoice_number',
    '',
    '',
    'def forwards(apps, schema_editor):',
    '    pass',
    '',
    '',
    'class Migration(migrations.Migration):',
    '    operations = [migrations.RunPython(forwards)]',
    '',
  ].join('\n');
  const root = makeProject({
    'django/apps/storico/models.py': 'def split_invoice_number(code):\n    return code\n',
    'django/config/__init__.py': '',
    'django/common/validators.py': 'def validate_code(value):\n    return value\n',
    'django/apps/storico/migrations/0003_split.py': committedImport,
  });
  // New: an import inside a function, a relative import, and a module used inside a function.
  write(root, 'django/apps/storico/migrations/0004_horizon.py', [
    'from decimal import Decimal',
    '',
    'from django.db import migrations',
    '',
    '',
    'def forwards(apps, schema_editor):',
    '    from config.utils import availability_horizon',
    '',
    '    return availability_horizon(Decimal(1))',
    '',
    '',
    'class Migration(migrations.Migration):',
    '    operations = [migrations.RunPython(forwards)]',
    '',
  ].join('\n'));
  write(root, 'django/apps/storico/migrations/0005_relative.py', 'from django.db import migrations\n\nfrom ..models import split_invoice_number\n\n\nclass Migration(migrations.Migration):\n    operations = []\n');
  write(root, 'django/apps/storico/migrations/0006_module_in_function.py', [
    'import apps.storico.models',
    'from django.db import migrations',
    '',
    '',
    'def forwards(apps, schema_editor):',
    '    apps.storico.models.split_invoice_number("2024/1")',
    '',
    '',
    'class Migration(migrations.Migration):',
    '    operations = [migrations.RunPython(forwards)]',
    '',
  ].join('\n'));
  // Allowed: what makemigrations writes for validators and upload_to, the standard library,
  // dependencies, get_model, and a function copied into the migration.
  write(root, 'django/apps/storico/migrations/0007_fine.py', [
    'import re',
    '',
    'import common.validators',
    'from django.conf import settings',
    'from django.db import migrations, models',
    'from fmc_django.common.fields import encryption_available',
    '',
    '',
    '# Copied from apps.storico.models (D29).',
    'def split_invoice_number(code):',
    '    return re.split("/", code)',
    '',
    '',
    'def forwards(apps, schema_editor):',
    '    Invoice = apps.get_model("storico", "Invoice")',
    '    for invoice in Invoice.objects.all():',
    '        split_invoice_number(invoice.code)',
    '',
    '',
    'class Migration(migrations.Migration):',
    '    operations = [',
    '        migrations.AlterField(model_name="invoice", name="code", field=models.CharField(max_length=9, validators=[common.validators.validate_code])),',
    '        migrations.RunPython(forwards),',
    '    ]',
    '',
  ].join('\n'));
  const { report } = checkRules(root, ['--all']);
  const d29 = report.findings.filter((f) => f.rule === 'D29').map((f) => `${f.file.replace(/^.*migrations\//, '')}:${f.line}:${f.level}`).sort();
  assert.deepEqual(d29, [
    '0003_split.py:3:warning',
    '0004_horizon.py:7:error',
    '0005_relative.py:3:error',
    '0006_module_in_function.py:1:error',
  ]);
  const committed = report.findings.find((f) => f.rule === 'D29' && f.level === 'warning');
  assert.match(committed.message, /identical copy of the function/);
});

test('check-rules flags new NOT NULL columns without a database default, only in new migrations (P11)', () => {
  const migration = [
    'from django.db import migrations, models',
    '',
    'class Migration(migrations.Migration):',
    '    operations = [',
    '        migrations.CreateModel(name="Badge", fields=[("id", models.BigAutoField(primary_key=True))]),',
    '        migrations.AddField(model_name="badge", name="label", field=models.CharField(default="", max_length=20)),',
    '        migrations.AddField(',
    '            model_name="service",',
    '            name="highlights",',
    '            field=models.TextField(blank=True, default=""),',
    '        ),',
    '        migrations.AddField(model_name="service", name="order", field=models.PositiveIntegerField(db_default=0, default=0)),',
    '        migrations.AddField(model_name="service", name="note", field=models.CharField(max_length=50, null=True)),',
    '        migrations.AddField(model_name="service", name="tags", field=models.ManyToManyField(to="company.tag")),',
    '        migrations.AddField(model_name="service", name="owner", field=models.ForeignKey(on_delete=models.CASCADE, to="account.user")),',
    '    ]',
    '',
  ].join('\n');
  const root = makeProject({ 'django/apps/company/migrations/0001_initial.py': '' });
  write(root, 'django/apps/company/migrations/0007_service_highlights.py', migration);
  // A model created by another new migration of the same app is new as well.
  write(root, 'django/apps/company/migrations/0006_profile.py', 'from django.db import migrations, models\n\nclass Migration(migrations.Migration):\n    operations = [migrations.CreateModel(name="Profile", fields=[])]\n');
  write(root, 'django/apps/company/migrations/0008_profile_year.py', 'from django.db import migrations, models\n\nclass Migration(migrations.Migration):\n    operations = [migrations.AddField(model_name="profile", name="year", field=models.IntegerField(default=2000))]\n');
  const { status, report } = checkRules(root);
  assert.equal(status, 1);
  const p11 = report.findings.filter((f) => f.rule === 'P11');
  assert.deepEqual(p11.map((f) => f.line), [7, 15]);
  assert.match(p11[0].message, /service\.highlights .*db_default/);
  // --all (CI) without the "In produzione:" line: P11 is skipped, and a note says so.
  const whole = checkRules(root, ['--all']);
  assert.equal(whole.report.findings.filter((f) => f.rule === 'P11').length, 0);
  assert.match(whole.report.notes.join(' '), /P11 not checked.*In produzione/);
});

test('check-rules P11 looks at the final state of the column and runs in --all from the commit in production (P05, P11)', () => {
  const add = (name, ops) => `from django.db import migrations, models\n\nclass Migration(migrations.Migration):\n    operations = [\n${ops.map((o) => `        ${o},`).join('\n')}\n    ]\n`;
  const root = makeProject({ 'django/apps/company/migrations/0001_initial.py': add('0001', ['migrations.CreateModel(name="Service", fields=[])', 'migrations.CreateModel(name="Company", fields=[])']) });
  const git = (...a) => spawnSync('git', ['-c', 'user.email=t@e.x', '-c', 'user.name=t', ...a], { cwd: root, encoding: 'utf8' });
  const production = git('rev-parse', '--short', 'HEAD').stdout.trim();
  write(root, 'PROGETTO.md', `## Fatti\n- In produzione: 2026-10-17-1646-${production} (${production}), 2026-10-17\n`);
  write(root, 'django/apps/company/migrations/0002_service_highlights.py', add('0002', [
    'migrations.AddField(model_name="service", name="highlights", field=models.TextField(blank=True, default=""))',
    'migrations.AddField(model_name="service", name="hook", field=models.CharField(blank=True, default="", max_length=80))',
    'migrations.AddField(model_name="company", name="is_internal", field=models.BooleanField(default=False))',
  ]));
  write(root, 'django/apps/company/migrations/0003_company_is_internal_default.py', add('0003', [
    'migrations.AlterField(model_name="company", name="is_internal", field=models.BooleanField(db_default=False, default=False))',
  ]));
  git('add', '-A');
  git('commit', '-q', '-m', 'new columns');
  // --all from the commit in production: is_internal is fixed by 0003, the other two are not.
  let p11 = checkRules(root, ['--all']).report.findings.filter((f) => f.rule === 'P11');
  assert.deepEqual(p11.map((f) => f.message.match(/column (\S+) /)[1]), ['service.highlights', 'service.hook']);
  assert.match(p11[0].message, /new migration with AlterField \(D29\)/);
  // The fix in a new migration: 0002 cannot change, the final state is what counts.
  write(root, 'django/apps/company/migrations/0004_service_db_defaults.py', add('0004', [
    'migrations.AlterField(model_name="service", name="highlights", field=models.TextField(blank=True, db_default="", default=""))',
    'migrations.AlterField(model_name="service", name="hook", field=models.CharField(blank=True, db_default="", default="", max_length=80))',
  ]));
  p11 = checkRules(root, ['--all']).report.findings.filter((f) => f.rule === 'P11');
  assert.deepEqual(p11, []);
  // A later AlterField that keeps the column NOT NULL without default does not fix it.
  write(root, 'django/apps/company/migrations/0005_service_hook_length.py', add('0005', [
    'migrations.AlterField(model_name="service", name="hook", field=models.CharField(blank=True, default="", max_length=120))',
  ]));
  p11 = checkRules(root, ['--since', production]).report.findings.filter((f) => f.rule === 'P11');
  assert.deepEqual(p11.map((f) => `${f.file.split('/').pop()}:${f.message.match(/column (\S+) /)[1]}`), ['0002_service_highlights.py:service.hook']);
});

test('check-rules warns about phase numbers in comments and routes without a title (G08, X02)', () => {
  const root = makeProject({ 'django/apps/crm/migrations/0001_initial.py': '# Fase 3: old comment, committed (D29)\n' });
  write(root, 'django/apps/crm/services.py', '# Fase 12: moved here from views (std/2-backend)\nTOTAL = 1  # why: VAT included\n');
  write(root, 'angular/src/app/features/quotes/quote.service.ts', '// Fase 4 del piano\n// Phase 1: collect the rows (a step of the algorithm, not a phase of the plan)\nexport const x = 1;\n');
  write(root, 'django/apps/crm/migrations/0002_new.py', '# fase 5: not committed yet\n');
  write(root, 'angular/src/app/app.routes.ts', [
    'export const routes = [',
    "  { path: '', component: HomePage, title: 'Home' },",
    "  { path: 'login', loadComponent: () => import('./login').then((m) => m.LoginPage) },",
    "  { path: 'area', component: Layout, children: [{ path: 'quotes', component: QuotesPage, title: 'Preventivi' }] },",
    "  { path: 'old', redirectTo: '' },",
    "  { path: 'x', component: XPage, data: { title: 'not the route title' } },",
    '];',
    '',
  ].join('\n'));
  const { report } = checkRules(root);
  const found = report.findings.filter((f) => ['G08', 'X02'].includes(f.rule)).map((f) => `${f.rule}:${f.file.split('/').pop()}:${f.line}`);
  assert.deepEqual(found.sort(), ['G08:0002_new.py:1', 'G08:quote.service.ts:1', 'G08:services.py:1', 'X02:app.routes.ts:3', 'X02:app.routes.ts:6']);
});

test('check-rules warns about executable files that are not scripts (G09)', () => {
  const root = makeProject({
    'CLAUDE.md': '# Project\n',
    'NGINX.CONF': 'server {}\n',
    'deploy/install.sh': 'echo hi\n',
    'scripts/run': '#!/usr/bin/env node\nconsole.log(1);\n',
    'django/manage.py': 'print(1)\n',
  });
  const git = (...a) => spawnSync('git', ['-c', 'user.email=t@e.x', '-c', 'user.name=t', ...a], { cwd: root, encoding: 'utf8' });
  // The bit is set in the index, as on Windows (core.fileMode false): the check reads git, not the disk.
  git('update-index', '--chmod=+x', 'CLAUDE.md', 'NGINX.CONF', 'deploy/install.sh', 'scripts/run');
  git('commit', '-q', '-m', 'modes');
  const { report } = checkRules(root, ['--all']);
  const found = report.findings.filter((f) => f.rule === 'G09').map((f) => f.file).sort();
  assert.deepEqual(found, ['CLAUDE.md', 'NGINX.CONF']);
  assert.ok(report.findings.filter((f) => f.rule === 'G09').every((f) => f.level === 'warning'));
});

test('check-rules warns when a disabled button gets pointer-events back (UI65)', () => {
  const root = makeProject({
    'angular/src/styles.css': [
      '@utility fmc-btn-reason {',
      '  &:disabled { pointer-events: auto; }',
      '}',
      '.btn[disabled] { @apply pointer-events-auto; }',
      '.btn:not(:disabled) { pointer-events: auto; }',
      '.btn:disabled { pointer-events: none; cursor: not-allowed; }',
      '.fmc-reason { pointer-events: auto; }',
      '',
    ].join('\n'),
    'angular/src/app/quotes/quote-list.html': [
      '<button type="button" class="btn pointer-events-auto" [disabled]="sent()">Send</button>',
      '<span class="tooltip cursor-not-allowed" [attr.data-tip]="reason()" tabindex="0"><button type="button" class="btn" disabled aria-describedby="r1">Send</button></span>',
      '<button type="button" class="btn pointer-events-auto">Open</button>',
      '',
    ].join('\n'),
  });
  const { report } = checkRules(root, ['--all']);
  const found = report.findings.filter((f) => f.rule === 'UI65').map((f) => `${f.file.split('/').pop()}:${f.line}`).sort();
  assert.deepEqual(found, ['quote-list.html:1', 'styles.css:2', 'styles.css:4']);
  assert.ok(report.findings.filter((f) => f.rule === 'UI65').every((f) => f.level === 'warning'));
});

test('check-rules: a beforeunload that asks for a confirmation (U29, X47)', () => {
  const component = [
    "import { Component } from '@angular/core';",
    '',
    '@Component({ selector: "app-x", template: "" })',
    'export class X {',
    '  remove(): void {',
    "    if (!confirm('Delete?')) return;",
    "    window.alert('Done');",
    "    const name = globalThis.prompt('Name');",
    '    this.confirm();',
    "    this.dialog.confirm({ title: 'Delete?' });",
    "    if (confirm('Leave?')) return; // check-rules: ignore U29 kept until the dialog of the app has a second button",
    '  }',
    '  confirm(): void {}',
    '  alert(message: string): Promise<void> { return Promise.resolve(); }',
    '  // confirm( in a comment does not count',
    "  label = 'alert(';",
    '}',
    'function prompt(question: string): string { return question; }',
    '',
  ].join('\n');
  const unload = [
    'export class Editor {',
    '  constructor() {',
    "    window.addEventListener('beforeunload', (event) => {",
    '      if (this.dirty) {',
    '        event.preventDefault();',
    "        event.returnValue = '';",
    '      }',
    '    });',
    '    // Only saves a draft: allowed.',
    "    window.addEventListener('beforeunload', () => this.saveDraft());",
    '  }',
    "  @HostListener('window:beforeunload', ['$event'])",
    '  onUnload(event: BeforeUnloadEvent): void {',
    '    event.preventDefault(); // check-rules: ignore U29 the old editor, replaced in the next phase',
    '  }',
    '}',
    '',
  ].join('\n');
  const root = makeProject({
    'angular/src/app/x.ts': component,
    'angular/src/app/editor.ts': unload,
    'angular/src/app/x.spec.ts': "spyOn(window, 'confirm'); confirm('in a test');\n",
    'django/apps/shop/views.py': 'def confirm(request):\n    return None\n',
  });
  const found = checkRules(root, ['--all']).report.findings.filter((f) => f.rule === 'U29').map((f) => `${f.level}:${f.file.split('/').pop()}:${f.line}`).sort();
  // confirm(), alert() and prompt() are ESLint's (no-alert, X54): check-rules keeps only beforeunload.
  assert.deepEqual(found, ['warning:editor.ts:5']);
});

test('check-rules L30: bulk_operation in a with header on several lines, as ruff format writes it (B-19)', () => {
  const services = [
    'from django.db import transaction',
    '',
    '',
    'def copy_orders(rows):',
    '    with (',
    '        transaction.atomic(),',
    '        bulk_operation("SH") as counts,',
    '    ):',
    '        Order.objects.bulk_create(rows)',
    '',
    '',
    'def copy_customers(',
    '    rows,',
    ') -> None:',
    '    Customer.objects.bulk_create(rows)',
    '',
    '',
    'def copy_more(rows):',
    '    with (',
    '        transaction.atomic(),',
    '    ):',
    '        Order.objects.bulk_create(rows)',
    '',
  ].join('\n');
  const root = makeProject({
    'django/apps/shop/signals.py': 'track_model(DOMAIN, Order)\ntrack_model(DOMAIN, Customer)\n',
    'django/apps/shop/services.py': services,
  });
  const { report } = checkRules(root, ['--all']);
  const l30 = report.findings.filter((f) => f.rule === 'L30').map((f) => `${f.level}:${f.line}`).sort();
  // The multi-line header with bulk_operation is fine; a def signature on several lines is not a
  // with header, and a with header without bulk_operation still counts.
  assert.deepEqual(l30, ['error:15', 'error:22']);
});

test('check-rules D07: a datetime from localtime() or a declared helper is local, and a line comment switches a rule off (B-19)', () => {
  const selectors = [
    'from django.utils import timezone',
    '',
    'from common.utils.dates import local',
    '',
    '',
    'def month_of(order):',
    '    start_at = local(order.start_at)',
    '    return start_at.month',
    '',
    '',
    'def day_of(order):',
    '    end_at = timezone.localtime(order.end_at)',
    '    return end_at.day',
    '',
    '',
    'def year_of(order):',
    '    return order.created_at.year',
    '',
    '',
    'def hour_of(order):',
    '    return order.paid_at.hour  # check-rules: ignore D07',
    '',
    '',
    'def other_rule(order):',
    '    return order.sent_at.hour  # check-rules: ignore L30',
    '',
  ].join('\n');
  const files = { 'django/apps/shop/selectors.py': selectors };
  const d07 = (root) => checkRules(root, ['--all']).report.findings.filter((f) => f.rule === 'D07').map((f) => f.line).sort((a, b) => a - b);
  // Without the helper declared, local() is not known.
  assert.deepEqual(d07(makeProject(files)), [8, 17, 25]);
  const declared = makeProject({ ...files, '.claude/fmc.json': JSON.stringify({ checkRules: { localtimeHelpers: ['common.utils.dates.local'] } }) });
  assert.deepEqual(d07(declared), [17, 25]);
});

test('check-rules: long comments are a warning on the changed files, on all files only once declared standardized (G08, X49)', () => {
  const py = [
    '# SPDX-License-Identifier: MIT',
    '# Copyright FMC-info',
    '# Licensed to the client',
    'import os  # noqa: F401',
    '',
    '',
    'def total(rows):',
    '    """Sum of the rows."""',
    '    return sum(rows)',
    '',
    '',
    'def explain(rows):',
    '    """Explain the rows.',
    '',
    '    A long story about the rows.',
    '    """',
    '    # First line of a long explanation',
    '    # second line of the explanation',
    '    # third line of the explanation',
    '    return rows',
    '',
    '',
    'class Thing:',
    "    # D29: copy of the function, the import broke the migration",
    `    name = "x"  # ${'w'.repeat(130)}`,
    '    # check-rules: ignore G08 kept on purpose',
    "    text = '# not a comment, a string'",
    '',
  ].join('\n');
  const ts = [
    '/**',
    ' * A component with a long story.',
    ' * More story.',
    ' */',
    'export class X {',
    '  // eslint-disable-next-line @typescript-eslint/no-explicit-any',
    "  url = 'http://example.com'; // short",
    '}',
    '',
  ].join('\n');
  const root = makeProject({
    'django/apps/shop/services.py': py,
    'django/apps/shop/migrations/0002_x.py': '# a\n# b\n# c\n',
    'angular/src/app/x.ts': ts,
  });
  const g08 = (r) => r.report.findings.filter((f) => f.rule === 'G08' && !/phase numbers/.test(f.message)).map((f) => `${f.file.split('/').pop()}:${f.line}`).sort();
  // Named files (as for the files changed in the branch): checked.
  const named = checkRules(root, ['django/apps/shop/services.py', 'angular/src/app/x.ts', 'django/apps/shop/migrations/0002_x.py']);
  assert.deepEqual(g08(named), ['services.py:13', 'services.py:17', 'services.py:25', 'x.ts:1']);
  assert.ok(named.report.findings.filter((f) => f.rule === 'G08').every((f) => f.level === 'warning'));
  // --all: not until the project declares the comments standardized.
  assert.deepEqual(g08(checkRules(root, ['--all'])), []);
  write(root, '.claude/fmc.json', JSON.stringify({ checkRules: { commentsStandardized: true } }));
  assert.deepEqual(g08(checkRules(root, ['--all'])), ['services.py:13', 'services.py:17', 'services.py:25', 'x.ts:1']);
});

/** A project with two management commands and the given schedule.yml (null: no file). */
function scheduleProject(schedule, extra = {}) {
  return makeProject({
    'django/manage.py': '',
    'django/apps/system/management/__init__.py': '',
    'django/apps/system/management/commands/__init__.py': '',
    'django/apps/system/management/commands/cleanup_logs.py': 'from django.core.management.base import BaseCommand\n',
    'django/apps/system/management/commands/cleanup_retained_files.py': 'from django.core.management.base import BaseCommand\n',
    'django/apps/system/management/commands/_helpers.py': '',
    'PROGETTO.md': '# demo\n\n## Fatti\n- Sito sul server: `demo`\n',
    ...(schedule === null ? {} : { 'deploy/schedule.yml': schedule }),
    ...extra,
  });
}

const scheduleFindings = (root, args = ['--all']) => checkRules(root, args).report.findings.filter((f) => f.rule === 'P20').map((f) => `${f.level} ${f.line} ${f.message}`);

test('check-rules P20: a valid deploy/schedule.yml, the defaults and the model of the plugin pass (X51)', () => {
  const valid = [
    '# Backups and maintenance',
    'backup:',
    '  database: demo_db              # PostgreSQL',
    '  paths: [www/media]',
    '  retention: {daily: 7, weekly: 4, monthly: 12}',
    '',
    'tasks:',
    '  - name: clean-logs',
    '    command: cleanup_logs --days 30 --before=2026-01-01 --to admin@example.com --tag a,b:c/d+e_f.g',
    '    cron: "30 3 * * *"',
    '    timeout: 30m',
    '  - name: retained-files',
    "    command: 'cleanup_retained_files'",
    '    cron: 0 4 * * 1-5',
    '    timeout: 6h',
    '- ignored',
  ];
  assert.match(scheduleFindings(scheduleProject(valid.join('\n'))).join('\n'), /error 16 Not valid: unexpected content/);
  assert.deepEqual(scheduleFindings(scheduleProject(valid.slice(0, -1).join('\n') + '\n')), []);
  // Every section is optional: an empty file, backup without keys, no tasks, "none" as database.
  for (const text of ['', '# only defaults\n', 'backup:\n', 'tasks: []\n', 'backup:\n  database: none\n', 'tasks:\n- name: clean-logs\n  command: cleanup_logs\n  cron: "0 4 * * *"\n']) {
    assert.deepEqual(scheduleFindings(scheduleProject(text)), [], JSON.stringify(text));
  }
  // The model: all its sections are comments, so it is valid as it is.
  const model = readFileSync(path.resolve(import.meta.dirname, '..', 'templates', 'deploy', 'schedule.yml'), 'utf8');
  assert.deepEqual(scheduleFindings(scheduleProject(model)), []);
  // Uncommented (one "# " less), its examples are valid too.
  const uncommented = model.split('\n').map((l) => l.replace(/^# ?(?=\s*(backup|tasks|database|paths|retention|- name|command|cron|timeout)\b)/, '')).join('\n');
  assert.notEqual(uncommented, model);
  assert.deepEqual(scheduleFindings(scheduleProject(uncommented)), []);
});

test('check-rules P20: missing file, not valid YAML, unknown keys (X51)', () => {
  assert.deepEqual(scheduleFindings(scheduleProject(null)), ['warning 1 Missing: every site declares its backups and periodic maintenance in deploy/schedule.yml (model in templates/deploy/ of the plugin).']);
  // Without Django (e.g. a static site) the file is not asked for.
  assert.deepEqual(scheduleFindings(makeProject({ 'index.html': '<p>x</p>\n' })), []);
  for (const [text, message] of [
    ['backup:\n\tdatabase: x\n', /error 2 Not valid: tab in the indentation/],
    ['backup:\n  database: x\n  paths: [www/media\n', /error 3 Not valid: flow collection not closed on the same line/],
    ['backup:\n  database: x\n  database: y\n', /error 3 Not valid: key "database" repeated/],
    ['backup:\n  database: &a x\n', /error 2 Not valid: "&a x" uses YAML features outside the format of P20/],
    ['backup:\n  database: "x\n', /error 2 Not valid: unterminated quoted string/],
    ['  backup:\n', /error 1 Not valid: the file must start at column 1/],
    ['backup:\n  database: x\n    paths: [www/media]\n', /error 3 Not valid: unexpected indentation/],
    ['backup:\n  database: x\njobs: []\n', /error 3 Unknown key "jobs": only "backup" and "tasks"/],
    ['backup:\n  database: x\n  keep: 3\n', /error 3 Unknown key "backup\.keep"/],
    ['backup: [a]\n', /error 1 "backup" must be a mapping/],
    ['- a\n', /error 1 The file must be a mapping/],
    ['backup:\n  database: x\ntasks: {a: 1}\n', /error 3 tasks must be a list/],
  ]) {
    assert.match(scheduleFindings(scheduleProject(text)).join('\n'), message, text);
  }
});

test('check-rules P20: backup database, paths and retention (X51)', () => {
  const backup = (lines) => `backup:\n${lines}\n`;
  assert.match(scheduleFindings(scheduleProject(backup('  database: my db'))).join('\n'), /error 2 backup\.database "my db" is not a database name/);
  const paths = scheduleFindings(scheduleProject(backup('  paths: [www/media, /srv/data, ../other, django, .env, config/.env.prod, ""]')));
  assert.deepEqual(paths.map((f) => f.replace(/^error 2 /, '')), [
    'backup.paths "/srv/data" is absolute: paths are relative to the folder of the site on the server.',
    'backup.paths "../other" goes outside the folder of the site (..).',
    'backup.paths "django" is in the repository: back up only data produced by the site (usually www/media).',
    'backup.paths ".env" is a .env: secrets are not data of the site.',
    'backup.paths "config/.env.prod" is a .env: secrets are not data of the site.',
    'backup.paths "" is empty or not a path.',
  ]);
  assert.match(scheduleFindings(scheduleProject(backup('  paths: www/media'))).join('\n'), /backup\.paths must be a list/);
  const retention = scheduleFindings(scheduleProject(backup('  retention: {daily: 0, weekly: x, yearly: 2}'))).join('\n');
  assert.match(retention, /retention\.daily must be a whole number above 0/);
  assert.match(retention, /retention\.weekly must be a whole number above 0/);
  assert.match(retention, /Unknown retention "yearly"/);
});

test('check-rules P20: tasks with names, commands, arguments, cron and timeout (X51)', () => {
  const task = (lines) => `tasks:\n${lines}\n`;
  const findings = scheduleFindings(scheduleProject(task([
    '  - name: Clean_Logs', //                                              2
    '    command: cleanup_logs | tail', //                                  3
    '    cron: "30 3 * *"', //                                               4
    '    timeout: 1d', //                                                    5
    '  - name: purge', //                                                    6
    '    command: python manage.py cleanup_logs', //                         7
    '    cron: "15 2 * * *"', //                                             8
    '  - name: purge', //                                                    9
    '    command: cleanup_logs --to $ADMIN', //                             10
    '    cron: "0 */1 * * *"', //                                           11
    '  - name: missing', //                                                 12
    '    command: rebuild_index --force', //                               13
    '    cron: "0 5 * * *"', //                                             14
    '    retries: 3', //                                                    15
    '  - name: helper', //                                                  16
    '    command: _helpers', //                                             17
    '    cron: "0 5 * * *"', //                                             18
    '    timeout: 30s', //                                                  19
    '  - name: no-cron', //                                                 20
    '    command: cleanup_logs;rm', //                                      21
    '  - name: a-very-long-name-for-a-maintenance-task', //                 22
    '    command: cleanup_logs --days=30 --mode=fast&', //                  23
    '    cron: "0 4 * * *"', //                                             24
    '    timeout: 7h', //                                                   25
  ].join('\n'))));
  const text = findings.join('\n');
  assert.match(text, /error 2 Task name "Clean_Logs" is not kebab-case/);
  assert.match(text, /error 3 Argument "\|" not allowed/);
  assert.match(text, /error 4 cron "30 3 \* \*" must have 5 fields/);
  assert.match(text, /error 5 timeout "1d" is not valid: a number with s, m or h, from 1m to 6h/);
  assert.match(text, /error 7 "python manage\.py cleanup_logs": write only the management command/);
  // 02:15, and every hour (which includes 01:00 and 02:00): inside the backup window 01:00-02:59.
  assert.match(text, /warning 8 cron "15 2 \* \* \*" runs inside the backup window 01:00-02:59/);
  assert.match(text, /warning 11 cron "0 \*\/1 \* \* \*" runs inside the backup window/);
  assert.match(text, /error 9 Task name "purge" repeated/);
  assert.match(text, /error 10 Argument "\$ADMIN" not allowed/);
  assert.match(text, /error 13 "rebuild_index" is not a management command of the project/);
  assert.match(text, /error 15 Unknown key "retries" in a task/);
  // Files starting with _ are not commands; 30s is under the minimum of 1m.
  assert.match(text, /error 17 "_helpers" is not a management command of the project/);
  assert.match(text, /error 19 timeout "30s" is not valid/);
  assert.match(text, /error 20 Task without "cron"/);
  assert.match(text, /error 21 "cleanup_logs;rm" is not a management command of the project/);
  // "task-demo-" + 39 characters = 49, over 40.
  assert.match(text, /error 22 "task-demo-a-very-long-name-for-a-maintenance-task" is 49 characters: the name on the server is at most 40\./);
  assert.match(text, /error 23 Argument "--mode=fast&" not allowed/);
  assert.match(text, /error 25 timeout "7h" is not valid/);
  assert.equal(findings.length, 18, text);
  // 03:00 is outside the window (02:59 is the last minute), 00:59 too.
  assert.deepEqual(scheduleFindings(scheduleProject(task('  - name: a\n    command: cleanup_logs\n    cron: "0 3 * * *"\n  - name: b\n    command: cleanup_logs\n    cron: "59 0 * * *"'))), []);
  assert.match(scheduleFindings(scheduleProject(task('  - name: a\n    command: cleanup_logs\n    cron: "59 2 * * *"'))).join('\n'), /warning 4 cron "59 2 \* \* \*" runs inside the backup window/);
});

test('check-rules P20: the site name of PROGETTO.md, or of the folder, sets the length of the task names (X51)', () => {
  const schedule = 'tasks:\n  - name: twenty-five-characters-ab\n    command: cleanup_logs\n    cron: "0 4 * * *"\n';
  // task-demo-<25> = 35: fine. With a long site name: over 40.
  assert.deepEqual(scheduleFindings(scheduleProject(schedule)), []);
  assert.match(scheduleFindings(scheduleProject(schedule, { 'PROGETTO.md': '- Sito sul server: `pharmastaff-prod`\n' })).join('\n'), /"task-pharmastaff-prod-twenty-five-characters-ab" is 47 characters: the name on the server is at most 40\./);
  // Without the line, the folder name (here the temporary folder) and the hint to write the line.
  assert.match(scheduleFindings(scheduleProject(schedule.replace('twenty-five-characters-ab', 'twenty-five-characters-ab-cdef'), { 'PROGETTO.md': '# demo\n' })).join('\n'), /from the folder name: write "- Sito sul server: <site>" in PROGETTO\.md/);
});

test('check-rules P20: without --all only when schedule.yml or a management command changes (X51)', () => {
  const root = scheduleProject('tasks:\n  - name: a\n    command: gone\n    cron: "0 4 * * *"\n');
  assert.deepEqual(scheduleFindings(root, []), []);
  write(root, 'django/apps/system/management/commands/cleanup_logs.py', '# changed\n');
  assert.match(scheduleFindings(root, []).join('\n'), /"gone" is not a management command/);
});

test('check-rules: one siglum, one table in FMC_LOG_OBJECTS (L33)', () => {
  const settings = [
    'FMC_LOG_DOMAINS = {"REG": "registry"}',
    'FMC_LOG_OBJECTS = {',
    '    "registry.Customer": "CL",',
    '    "registry.Contact": "CN",',
    '    # "registry.Old": "CL",',
    '    "planning.Calendar": "CL",',
    '    "planning.Mail": "ML",',
    '    "planning.Row": "DB",',
    '    "planning.Plan": "pl",',
    '}',
    'OTHER = {"a.B": "CL"}',
    '',
  ].join('\n');
  const root = makeProject({ 'django/manage.py': '', 'django/config/settings/base.py': settings });
  const sigla = (report) => report.findings.filter((f) => f.rule === 'L33').map((f) => `${f.level}:${f.line}:${f.message.match(/"(\w+)"/)[1]}`);
  assert.deepEqual(sigla(checkRules(root, ['--all']).report), ['error:6:CL', 'error:7:ML', 'error:8:DB', 'error:9:pl']);
  // Also when only the settings file is in scope, and nothing for a clean list.
  assert.equal(sigla(checkRules(root, ['django/config/settings/base.py']).report).length, 4);
  write(root, 'django/config/settings/base.py', 'FMC_LOG_OBJECTS = {"registry.Customer": "CL", "registry.Contact": "CN"}\n');
  assert.deepEqual(sigla(checkRules(root, ['--all']).report), []);
});

test('check-rules: shared packages from vendor/, never from a release URL (K04)', () => {
  const k04 = (root) => checkRules(root, ['--all']).report.findings.filter((f) => f.rule === 'K04').map((f) => `${f.file}:${f.line}:${f.message}`);
  const backendDockerfile = (copyFirst) => ['FROM python:3.14-slim', 'WORKDIR /app', ...(copyFirst ? ['COPY requirements.txt ./', 'COPY vendor/ vendor/', 'RUN pip install -r requirements.txt'] : ['COPY requirements.txt ./', 'RUN pip install -r requirements.txt', 'COPY vendor/ vendor/']), ''].join('\n');
  const frontendDockerfile = 'FROM node:24\nWORKDIR /app\nCOPY . .\nRUN npm ci\n';

  // Old form: one error per file, on the line of the package.
  const old = makeProject({
    'django/manage.py': '',
    'django/requirements.txt': 'Django==6.1.4\nfmc-django @ https://github.com/FMC-info/fmc-django/releases/download/v0.9.0/fmc_django-0.9.0-py3-none-any.whl\n',
    'angular/angular.json': '{}',
    'angular/package.json': '{\n  "dependencies": {\n    "@fmc/ui": "https://github.com/FMC-info/fmc-ui/releases/download/v0.9.0/fmc-ui-0.9.0.tgz"\n  }\n}\n',
  });
  const oldFindings = k04(old);
  assert.equal(oldFindings.length, 2, oldFindings.join('\n'));
  assert.match(oldFindings.join('\n'), /^django\/requirements\.txt:2:fmc-django is installed from a release URL/m);
  assert.match(oldFindings.join('\n'), /^angular\/package\.json:3:@fmc\/ui is installed from a release URL/m);

  // New form, everything in place: nothing to report.
  const pinned = {
    'django/manage.py': '',
    'django/requirements.txt': 'Django==6.1.4\n./vendor/fmc_django-0.9.0-py3-none-any.whl\n',
    'django/Dockerfile': backendDockerfile(true),
    'django/.dockerignore': '.env\n',
    'angular/angular.json': '{}',
    'angular/package.json': JSON.stringify({ dependencies: { '@fmc/ui': 'file:vendor/fmc-ui-0.9.0.tgz' } }, null, 2),
    'angular/Dockerfile': frontendDockerfile,
    '.gitignore': 'django/vendor/\nangular/vendor/\n',
  };
  assert.deepEqual(k04(makeProject(pinned)), []);

  // vendor/ committed and not ignored, installed before the copy, left out of the build.
  const wrong = makeProject({
    ...pinned,
    '.gitignore': 'angular/vendor/\n',
    'django/vendor/fmc_django-0.9.0-py3-none-any.whl': 'x',
    'django/Dockerfile': backendDockerfile(false),
    'angular/Dockerfile': 'FROM node:24\nCOPY package.json package-lock.json ./\nRUN npm ci\nCOPY . .\n',
    'angular/.dockerignore': 'node_modules\nvendor/\n',
  });
  const text = k04(wrong).join('\n');
  assert.match(text, /django\/vendor\/ is not ignored by git/);
  assert.match(text, /files of django\/vendor\/ are committed/);
  assert.match(text, /django\/Dockerfile:4:the image installs the dependencies before vendor\/ is copied/);
  assert.match(text, /angular\/Dockerfile:3:the image installs the dependencies before vendor\/ is copied/);
  assert.match(text, /angular\/\.dockerignore:2:vendor\/ is left out of the Docker build/);
  assert.equal(k04(wrong).length, 5, text);

  // A project that develops the package from the folder next to it pins nothing: no finding.
  assert.deepEqual(k04(makeProject({ 'django/manage.py': '', 'django/requirements.txt': 'Django==6.1.4\n-e ../fmc-django\n' })), []);
});
