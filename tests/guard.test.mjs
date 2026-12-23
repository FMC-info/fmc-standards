// Tests of guard.mjs and read-guard.mjs.
// Run on Linux and Windows by .github/workflows/test.yml; locally: node --test tests/guard.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { decision, gitIn, makeProject, runHook, shell, write } from './helpers.mjs';

test('guard blocks writing a real .env file', () => {
  const root = makeProject();
  const result = runHook('guard.mjs', { tool_input: { file_path: path.join(root, 'django', '.env'), content: 'A=1' } }, root);
  assert.equal(result.status, 2, result.stderr);
});

test('guard allows .env.example', () => {
  const root = makeProject();
  const result = runHook('guard.mjs', { tool_input: { file_path: path.join(root, 'django', '.env.example'), content: 'A=1' } }, root);
  assert.equal(result.status, 0, result.stderr);
});

test('guard blocks editing a committed migration but allows a new one', () => {
  const root = makeProject({ 'django/apps/crm/migrations/0001_initial.py': 'x = 1\n' });
  const committed = runHook('guard.mjs', { tool_input: { file_path: path.join(root, 'django/apps/crm/migrations/0001_initial.py'), new_string: 'y' } }, root);
  assert.equal(committed.status, 2, committed.stderr);
  const fresh = runHook('guard.mjs', { tool_input: { file_path: path.join(root, 'django/apps/crm/migrations/0002_data.py'), content: 'y' } }, root);
  assert.equal(fresh.status, 0, fresh.stderr);
});

// D29 exception: a committed migration that imports project code (an app being renamed).
const storicoModels = [
  'import re',
  '',
  'from django.db import models',
  '',
  '',
  'def split_invoice_number(code):',
  '    """Year and number of an invoice code like 2024/0012."""',
  '    match = re.match(r"(\\d{4})/(\\d+)", code)',
  '    return int(match.group(1)), int(match.group(2))',
  '',
  '',
  'class Invoice(models.Model):',
  '    code = models.CharField(max_length=20)',
  '',
].join('\n');

const storicoMigration = [
  'from django.db import migrations',
  '',
  'from apps.storico.models import split_invoice_number',
  '',
  '',
  'def forwards(apps, schema_editor):',
  '    # Codes written before 2023 have no year.',
  '    Invoice = apps.get_model("storico", "Invoice")',
  '    for invoice in Invoice.objects.all():',
  '        invoice.year, invoice.number = split_invoice_number(invoice.code)',
  '        invoice.save()',
  '',
  '',
  'class Migration(migrations.Migration):',
  '    dependencies = [("storico", "0002_invoice_code")]',
  '    operations = [migrations.RunPython(forwards, migrations.RunPython.noop)]',
  '',
].join('\n');

const copiedHead = [
  'import re',
  '',
  'from django.db import migrations',
  '',
  '',
  '# Copied from apps.storico.models: the app was renamed and a migration must not import app code (D29).',
  'def split_invoice_number(code):',
  '    """Year and number of an invoice code like 2024/0012."""',
  '    match = re.match(r"(\\d{4})/(\\d+)", code)',
  '    return int(match.group(1)), int(match.group(2))',
  '',
  '',
].join('\n');

// The whole migration after the fix: the copied function in place of the import, the rest as it was.
const copiedMigration = copiedHead + storicoMigration.split('\n').slice(5).join('\n');

/** bartolomeo-like project: storico renamed to archive with git mv, the rename committed or not. */
function renamedApp({ commitRename }) {
  const root = makeProject({
    'django/apps/storico/__init__.py': '',
    'django/apps/storico/models.py': storicoModels,
    'django/apps/storico/migrations/__init__.py': '',
    'django/apps/storico/migrations/0003_split_codes.py': storicoMigration,
  });
  const git = (...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  git('mv', 'django/apps/storico', 'django/apps/archive');
  if (commitRename) git('-c', 'user.email=test@example.com', '-c', 'user.name=test', 'commit', '-q', '-m', 'rename');
  return { root, file: path.join(root, 'django', 'apps', 'archive', 'migrations', '0003_split_codes.py') };
}

/** The reason of a PreToolUse "ask" decision; fails if the hook did not ask. */
const askedUser = (result) => {
  assert.equal(result.status, 0, result.stderr);
  const decision = JSON.parse(result.stdout).hookSpecificOutput;
  assert.equal(decision.permissionDecision, 'ask');
  return decision.permissionDecisionReason;
};

test('guard asks the user when a committed migration only gets a copy of the function it imported (D29)', () => {
  for (const commitRename of [false, true]) {
    const { root, file } = renamedApp({ commitRename });
    // Edit: the import line becomes a comment and the identical function, plus import re.
    const edit = runHook('guard.mjs', {
      tool_name: 'Edit',
      tool_input: {
        file_path: file,
        old_string: 'from django.db import migrations\n\nfrom apps.storico.models import split_invoice_number\n\n\n',
        new_string: copiedHead,
      },
    }, root);
    const reason = askedUser(edit);
    assert.match(reason, /split_invoice_number\(\) from apps\.storico\.models, identical to django\/apps\/storico\/models\.py/);
    assert.match(reason, /SQLite and on PostgreSQL/);
    assert.match(reason, /Scelte e deroghe/);
    // Write with the whole file, with Windows line ends: same verdict.
    askedUser(runHook('guard.mjs', { tool_name: 'Write', tool_input: { file_path: file, content: copiedMigration.replace(/\n/g, '\r\n') } }, root));
  }
});

test('guard still blocks any other change to a committed migration, also next to a copied function (D29)', () => {
  const { root, file } = renamedApp({ commitRename: false });
  const write = (text) => runHook('guard.mjs', { tool_name: 'Write', tool_input: { file_path: file, content: text } }, root);
  // Operations changed.
  const operations = write(copiedMigration.replace('migrations.RunPython.noop', 'forwards'));
  assert.equal(operations.status, 2, operations.stdout);
  assert.match(operations.stderr, /touches more than the import/);
  // Dependencies changed.
  assert.equal(write(copiedMigration.replace('0002_invoice_code', '0002_other')).status, 2);
  // A line of the data function changed, or an existing comment removed.
  assert.equal(write(copiedMigration.replace('invoice.save()', 'invoice.save(update_fields=["year"])')).status, 2);
  assert.equal(write(copiedMigration.replace('    # Codes written before 2023 have no year.\n', '')).status, 2);
  // Copy not identical to the committed function.
  const different = write(copiedMigration.replace('int(match.group(2))', 'int(match.group(2)) + 1'));
  assert.equal(different.status, 2);
  assert.match(different.stderr, /not an identical copy/);
  // A new import of project code.
  const newImport = write(copiedMigration.replace('import re\n', 'import re\n\nfrom apps.archive.models import Invoice\n'));
  assert.equal(newImport.status, 2);
  assert.match(newImport.stderr, /adds an import of project code/);
  // A function that the migration did not import.
  const invented = write(copiedMigration.replace('class Migration', 'def helper():\n    return 1\n\n\nclass Migration'));
  assert.equal(invented.status, 2);
  assert.match(invented.stderr, /not a function the migration imported/);
  // Only an edit, no copy: the usual block.
  assert.equal(write(storicoMigration.replace('noop', 'noop  # reverse')).status, 2);
  // The shell never gets the exception.
  const shellEdit = runHook('shell-guard.mjs', { tool_name: 'Bash', tool_input: { command: 'rm django/apps/archive/migrations/0003_split_codes.py' } }, root);
  assert.equal(shellEdit.status, 2);
  assert.match(shellEdit.stderr, /Edit tool, which asks the user/);
});

test('guard blocks hard-coded secrets and allows settings read from .env', () => {
  const root = makeProject();
  const file = path.join(root, 'django/config/settings/base.py');
  const bad = runHook('guard.mjs', { tool_input: { file_path: file, content: 'SECRET_KEY = "abcdefghijklmnop"' } }, root);
  assert.equal(bad.status, 2, bad.stderr);
  const good = runHook('guard.mjs', { tool_input: { file_path: file, content: "SECRET_KEY = config('SECRET_KEY')" } }, root);
  assert.equal(good.status, 0, good.stderr);
});

test('guard allows fake passwords in test helpers and factories', () => {
  const root = makeProject();
  for (const name of ['django/common/testing.py', 'django/apps/crm/factories.py', 'django/apps/crm/tests/test_api.py']) {
    const result = runHook('guard.mjs', { tool_input: { file_path: path.join(root, name), content: 'PASSWORD = "Str0ngPassw0rd!"' } }, root);
    assert.equal(result.status, 0, `${name}: ${result.stderr}`);
  }
});

test('guard blocks unquoted secrets in files but not fake values', () => {
  const root = makeProject();
  const file = path.join(root, 'deploy/services/photon/compose.env');
  assert.equal(runHook('guard.mjs', { tool_input: { file_path: file, content: 'API_TOKEN=a8F3kd92jf83kd0s9d8f\n' } }, root).status, 2);
  const ci = path.join(root, '.github/workflows/ci.yml');
  assert.equal(runHook('guard.mjs', { tool_input: { file_path: ci, content: 'env:\n  SECRET_KEY: "ci-not-a-real-secret"\n' } }, root).status, 0);
});

test('guard blocks camelCase secrets in TypeScript but not public site keys', () => {
  const root = makeProject();
  const file = path.join(root, 'angular/src/app/core/config.ts');
  const bad = runHook('guard.mjs', { tool_input: { file_path: file, content: "const apiKey = 'abcd1234efgh5678';" } }, root);
  assert.equal(bad.status, 2, bad.stderr);
  const good = runHook('guard.mjs', { tool_input: { file_path: file, content: "const recaptchaSiteKey = '6LcAAAAAAAAAAAAAAAAAAAAA';" } }, root);
  assert.equal(good.status, 0, good.stderr);
});

test('read-guard blocks reading the real .env with Read and Grep', () => {
  const root = makeProject();
  const read = (input) => runHook('read-guard.mjs', { tool_name: 'Read', tool_input: input }, root);
  assert.equal(read({ file_path: path.join(root, 'django', '.env') }).status, 2);
  assert.equal(read({ file_path: path.join(root, 'django', '.env.local') }).status, 2);
  assert.equal(read({ file_path: path.join(root, 'django', '.env.example') }).status, 0);
  assert.equal(read({ file_path: path.join(root, 'django', 'config', 'settings', 'base.py') }).status, 0);
  for (const glob of ['**/*.env*', '.env', '*.env', '**/.env*', '{*.py,.env}']) {
    assert.equal(read({ pattern: 'RECAPTCHA', glob }).status, 2, glob);
  }
  for (const glob of ['*.py', '**/*.ts', '.env.example', '!.env', '**/settings/*.py']) {
    assert.equal(read({ pattern: 'RECAPTCHA', glob }).status, 0, glob);
  }
  assert.equal(read({ pattern: 'X', path: path.join(root, 'django', '.env') }).status, 2);
  assert.equal(read({ pattern: 'X', path: path.join(root, 'django') }).status, 0);
});

test('the shared packages change only from the projects that develop them (K05)', () => {
  const site = makeProject();
  const pkg = mkdtempSync(path.join(tmpdir(), 'fmc-django-'));
  const gitIn = (cwd, ...args) => spawnSync('git', ['-c', 'user.email=t@e.x', '-c', 'user.name=t', ...args], { cwd, encoding: 'utf8' });
  gitIn(pkg, 'init', '-q', '-b', 'main');
  writeFileSync(path.join(pkg, 'pyproject.toml'), '[project]\nname = "fmc-django"\n');
  mkdirSync(path.join(pkg, 'src', 'fmc_django'), { recursive: true });
  writeFileSync(path.join(pkg, 'src', 'fmc_django', '__init__.py'), '');
  gitIn(pkg, 'add', 'pyproject.toml');
  gitIn(pkg, 'commit', '-q', '-m', 'first');
  const target = path.join(pkg, 'src', 'fmc_django', 'log.py');
  const edit = (root) => runHook('guard.mjs', { tool_name: 'Write', tool_input: { file_path: target, content: 'x = 1\n' } }, root);

  // A site that does not develop the packages: reading yes, writing no.
  assert.equal(edit(site).status, 2);
  assert.match(edit(site).stderr, /shared package fmc-django/);
  assert.equal(shell(site, `git -C ${pkg} commit -m x`).status, 2);
  assert.equal(shell(site, `cd ${pkg} && git push origin main`).status, 2);
  assert.equal(shell(site, `rm ${target}`).status, 2);
  assert.equal(shell(site, `echo x > ${target}`).status, 2);
  assert.equal(shell(site, `git -C ${pkg} log --oneline`).status, 0);
  assert.equal(shell(site, `cat ${path.join(pkg, 'pyproject.toml')}`).status, 0);

  // The project that develops them, and the package itself, may change them.
  const dev = makeProject({ '.claude/fmc.json': JSON.stringify({ developsPackages: true }) });
  assert.equal(edit(dev).status, 0);
  assert.equal(shell(dev, `rm ${target}`).status, 0);
  assert.notEqual(shell(dev, `git -C ${pkg} commit -m x`).status, 2);
  assert.equal(edit(pkg).status, 0);
});
