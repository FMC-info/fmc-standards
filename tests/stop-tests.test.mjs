// Tests of stop-tests.mjs, post-edit.mjs and stop-check.mjs.
// Run on Linux and Windows by .github/workflows/test.yml; locally: node --test tests/stop-tests.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os, { tmpdir } from 'node:os';
import path from 'node:path';
import { checkRules, isWindows, makeProject, runHook, runScript, scripts, write } from './helpers.mjs';

// A fake manage.py: exits with the code in FAIL_DJANGO, and fails if DB_ENGINE is set to 'postgres'.
const fakeManage = [
  'import os, sys',
  'if os.environ.get("DB_ENGINE") == "postgres":',
  '    print("would need PostgreSQL"); sys.exit(1)',
  'sys.exit(int(os.environ.get("FAIL_DJANGO", "0")))',
  '',
].join('\n');

test('stop-tests runs the whole Django suite for a change anywhere under django/', () => {
  // core/ has no apps.py under apps/: the old per-app selection skipped it entirely.
  const root = makeProject({ 'django/manage.py': fakeManage, 'django/core/views.py': 'x = 1\n' });
  write(root, 'django/core/views.py', 'x = 2\n');
  const result = runHook('stop-tests.mjs', {}, root, { FAIL_DJANGO: '1' });
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, /Django tests/);
});

test('stop-tests uses the check-rules copy of the project, so a new check waits for /fmc:aggiorna-standard', () => {
  // The project's copy knows nothing of D07 errors: the UTC day written now does not block yet.
  const copy = "process.stdout.write('check-rules: 1 files checked, 0 errors\\n');\n";
  const root = makeProject({ '.claude/standards/check-rules.mjs': copy, 'docs/a.md': 'x\n' });
  write(root, 'django/apps/crm/services.py', 'from django.utils import timezone\n\n\ndef f():\n    return timezone.now().date()\n');
  const withCopy = runHook('stop-tests.mjs', {}, root);
  assert.doesNotMatch(withCopy.stderr, /check-rules/);
  // Without the copy (a project not yet standardized) the plugin's check-rules blocks it.
  rmSync(path.join(root, '.claude', 'standards', 'check-rules.mjs'));
  const withPlugin = runHook('stop-tests.mjs', {}, root);
  assert.equal(withPlugin.status, 2);
  assert.match(withPlugin.stderr, /\[D07\]/);
});

test('stop-tests fails when Django ran zero tests (D55)', () => {
  const manage = 'print("Ran 0 tests in 0.000s")\nprint()\nprint("NO TESTS RAN")\n';
  const root = makeProject({ 'django/manage.py': manage, 'django/apps/crm/apps.py': '' });
  write(root, 'django/apps/crm/models.py', 'x = 1\n');
  const result = runHook('stop-tests.mjs', {}, root);
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, /no Django test ran/);
});

test('stop-tests waits while a subagent is still running', () => {
  const root = makeProject({ 'django/manage.py': fakeManage, 'django/apps/crm/apps.py': '' });
  write(root, 'django/apps/crm/models.py', 'x = 1\n');
  const data = mkdtempSync(path.join(tmpdir(), 'fmc-data-'));
  const env = { CLAUDE_PLUGIN_DATA: data, FAIL_DJANGO: '1' };
  const session = { session_id: 's1', agent_id: 'a1', agent_type: 'fmc:backend' };
  const start = spawnSync(process.execPath, [path.join(scripts, 'agents-tracker.mjs'), 'start'], { input: JSON.stringify(session), encoding: 'utf8', env: { ...process.env, ...env } });
  assert.equal(start.status, 0, start.stderr);
  assert.equal(runHook('stop-tests.mjs', { session_id: 's1' }, root, env).status, 0);
  spawnSync(process.execPath, [path.join(scripts, 'agents-tracker.mjs'), 'stop'], { input: JSON.stringify(session), encoding: 'utf8', env: { ...process.env, ...env } });
  assert.equal(runHook('stop-tests.mjs', { session_id: 's1' }, root, env).status, 2);
});

test('stop-tests passes when Django tests pass and skips when stop_hook_active', () => {
  const root = makeProject({ 'django/manage.py': fakeManage, 'django/apps/crm/apps.py': '' });
  write(root, 'django/apps/crm/models.py', 'x = 1\n');
  assert.equal(runHook('stop-tests.mjs', {}, root).status, 0);
  assert.equal(runHook('stop-tests.mjs', { stop_hook_active: true }, root, { FAIL_DJANGO: '1' }).status, 0);
});

test('with config/settings/test.py the Django checks use --settings=config.settings.test and no djangoTestEnv (D55)', () => {
  const manage = [
    'import os, sys',
    'if "--settings=config.settings.test" not in sys.argv:',
    '    print("test settings not used"); sys.exit(1)',
    'if os.environ.get("DB_ENGINE") == "":',
    '    print("djangoTestEnv applied"); sys.exit(1)',
    'sys.exit(0)',
    '',
  ].join('\n');
  const root = makeProject({
    'django/manage.py': manage,
    'django/config/settings/test.py': '',
    'django/apps/crm/apps.py': '',
    '.claude/fmc.json': JSON.stringify({ djangoTestEnv: { DB_ENGINE: '' } }),
  });
  write(root, 'django/apps/crm/models.py', 'x = 1\n');
  const result = runHook('stop-tests.mjs', {}, root, { DB_ENGINE: 'postgres' });
  assert.equal(result.status, 0, result.stderr);
});

test('stop-tests applies djangoTestEnv from .claude/fmc.json', () => {
  const root = makeProject({
    'django/manage.py': fakeManage,
    'django/apps/crm/apps.py': '',
    '.claude/fmc.json': JSON.stringify({ djangoTestEnv: { DB_ENGINE: '' } }),
  });
  write(root, 'django/apps/crm/models.py', 'x = 1\n');
  const result = runHook('stop-tests.mjs', {}, root, { DB_ENGINE: 'postgres' });
  assert.equal(result.status, 0, result.stderr);
});

test('stop-tests finds a virtualenv in the folder that contains the project', () => {
  // The fake "python" in the parent .venv records that it was the one called.
  const parent = mkdtempSync(path.join(tmpdir(), 'fmc-parent-'));
  const root = path.join(parent, 'site');
  mkdirSync(root);
  for (const [name, content] of Object.entries({ 'django/manage.py': fakeManage, 'django/apps/crm/apps.py': '', '.claude/standards/VERSION': '0.0.0\n' })) {
    write(root, name, content);
  }
  spawnSync('git', ['init', '-q'], { cwd: root });
  spawnSync('git', ['add', '-A'], { cwd: root });
  spawnSync('git', ['-c', 'user.email=t@e.com', '-c', 'user.name=t', 'commit', '-q', '-m', 'i'], { cwd: root });
  const marker = path.join(parent, 'called.txt');
  if (isWindows) {
    // Windows looks for .venv\Scripts\python.exe: copy the real Node binary is not possible for Python,
    // so this case is covered on Linux only.
    return;
  }
  write(parent, '.venv/bin/python', `#!/bin/sh\necho called > "${marker}"\nexit 0\n`);
  spawnSync('chmod', ['+x', path.join(parent, '.venv/bin/python')]);
  write(root, 'django/apps/crm/models.py', 'x = 1\n');
  assert.equal(runHook('stop-tests.mjs', {}, root).status, 0);
  assert.equal(readFileSync(marker, 'utf8').trim(), 'called');
});

function angularProject(exitCode) {
  const root = makeProject({
    'angular/package.json': JSON.stringify({ name: 'fake', private: true, scripts: { test: 'node test.js' } }),
    'angular/test.js': `process.exit(${exitCode});\n`,
    'angular/node_modules/.keep': '',
    'angular/src/app/app.ts': 'export const a = 1;\n',
  });
  write(root, 'angular/src/app/app.ts', 'export const a = 2;\n');
  return root;
}

test('stop-tests runs the Angular tests through npm and reports a failure', () => {
  const result = runHook('stop-tests.mjs', {}, angularProject(1));
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, /Angular tests/);
});

test('stop-tests passes when the Angular tests pass', () => {
  const result = runHook('stop-tests.mjs', {}, angularProject(0));
  assert.equal(result.status, 0, result.stderr);
});

test('stop-tests runs the Angular tests when only a configuration file changed', () => {
  const root = angularProject(1);
  spawnSync('git', ['checkout', '--', 'angular/src/app/app.ts'], { cwd: root });
  write(root, 'angular/angular.json', '{}\n');
  const result = runHook('stop-tests.mjs', {}, root);
  assert.equal(result.status, 2, result.stderr);
});

test('stop-tests skips Angular tests when angularTests is false', () => {
  const root = angularProject(1);
  write(root, '.claude/fmc.json', JSON.stringify({ angularTests: false }));
  assert.equal(runHook('stop-tests.mjs', {}, root).status, 0);
});

test('hooks do nothing in projects that are not standardized', () => {
  const root = makeProject({ 'django/manage.py': fakeManage, 'django/apps/crm/apps.py': '' }, { standardized: false });
  write(root, 'django/apps/crm/models.py', 'x = 1\n');
  assert.equal(runHook('stop-tests.mjs', {}, root, { FAIL_DJANGO: '1' }).status, 0);
});

const hasRuff = !spawnSync('ruff', ['--version']).error;

test('post-edit formats Python but keeps an import not used yet', (t) => {
  if (!hasRuff) return t.skip('ruff not installed');
  const root = makeProject({ 'django/manage.py': '' });
  write(root, 'django/apps/crm/models.py', 'import os\nx=1\n');
  const result = runHook('post-edit.mjs', { tool_input: { file_path: path.join(root, 'django/apps/crm/models.py') } }, root);
  assert.equal(result.status, 0, result.stderr);
  const text = readFileSync(path.join(root, 'django/apps/crm/models.py'), 'utf8');
  assert.match(text, /import os/);
  assert.match(text, /x = 1/);
});

test('post-edit reports a syntax error', (t) => {
  if (!hasRuff) return t.skip('ruff not installed');
  const root = makeProject({ 'django/manage.py': '' });
  write(root, 'django/apps/crm/models.py', 'def broken(:\n');
  const result = runHook('post-edit.mjs', { tool_input: { file_path: path.join(root, 'django/apps/crm/models.py') } }, root);
  assert.equal(result.status, 2, result.stderr);
});

test('post-edit ignores Python files outside django/', (t) => {
  if (!hasRuff) return t.skip('ruff not installed');
  const root = makeProject();
  write(root, 'tools/script.py', 'x=1\n');
  assert.equal(runHook('post-edit.mjs', { tool_input: { file_path: path.join(root, 'tools/script.py') } }, root).status, 0);
  assert.equal(readFileSync(path.join(root, 'tools/script.py'), 'utf8'), 'x=1\n');
});

test('stop-tests removes unused imports once the reply is finished', (t) => {
  if (!hasRuff) return t.skip('ruff not installed');
  const root = makeProject({ 'django/manage.py': fakeManage });
  write(root, 'django/apps/crm/models.py', 'import os\nx = 1\n');
  assert.equal(runHook('stop-tests.mjs', {}, root).status, 0);
  assert.doesNotMatch(readFileSync(path.join(root, 'django/apps/crm/models.py'), 'utf8'), /import os/);
});

test('stop-tests and post-edit never reformat a migration (D29)', (t) => {
  if (!hasRuff) return t.skip('ruff not installed');
  const root = makeProject({ 'django/manage.py': fakeManage });
  const migration = 'import os\nx=1\n';
  write(root, 'django/apps/system/log/migrations/0001_initial.py', migration);
  assert.equal(runHook('stop-tests.mjs', {}, root).status, 0);
  assert.equal(readFileSync(path.join(root, 'django/apps/system/log/migrations/0001_initial.py'), 'utf8'), migration);
  const file = path.join(root, 'django/apps/system/log/migrations/0001_initial.py');
  assert.equal(runHook('post-edit.mjs', { tool_input: { file_path: file } }, root).status, 0);
  assert.equal(readFileSync(file, 'utf8'), migration);
});

test('stop-tests honours the exclude list of the project ruff.toml', (t) => {
  if (!hasRuff) return t.skip('ruff not installed');
  const root = makeProject({ 'django/manage.py': fakeManage, 'django/ruff.toml': 'extend-exclude = ["legacy"]\n' });
  write(root, 'django/legacy/old.py', 'import os\nx=1\n');
  assert.equal(runHook('stop-tests.mjs', {}, root).status, 0);
  assert.equal(readFileSync(path.join(root, 'django/legacy/old.py'), 'utf8'), 'import os\nx=1\n');
});

function fakeEslint(root, output, code) {
  const bin = path.join(root, 'angular', 'node_modules', '.bin');
  mkdirSync(bin, { recursive: true });
  writeFileSync(path.join(bin, 'eslint.js'), `console.log(${JSON.stringify(output)}); process.exit(${code});\n`);
  writeFileSync(path.join(bin, 'eslint'), `#!/bin/sh\nexec node "$(dirname "$0")/eslint.js" "$@"\n`, { mode: 0o755 });
  writeFileSync(path.join(bin, 'eslint.cmd'), '@node "%~dp0eslint.js" %*\r\n');
}

test('post-edit does not report an unused import in Angular, only a syntax error', () => {
  const root = makeProject();
  write(root, 'angular/src/app/app.ts', "import { x } from '@shared/x';\n");
  fakeEslint(root, "app.ts\n  1:10  error  'x' is defined but never used  @typescript-eslint/no-unused-vars", 1);
  const input = { tool_input: { file_path: path.join(root, 'angular/src/app/app.ts') } };
  assert.equal(runHook('post-edit.mjs', input, root).status, 0);
  fakeEslint(root, 'app.ts\n  1:1  error  Parsing error: Declaration or statement expected', 1);
  assert.equal(runHook('post-edit.mjs', input, root).status, 2);
});

test('stop-tests runs ESLint on the changed Angular files', () => {
  const root = makeProject();
  write(root, 'angular/src/app/app.ts', "import { x } from '@shared/x';\n");
  fakeEslint(root, "app.ts\n  1:10  error  'x' is defined but never used  @typescript-eslint/no-unused-vars", 1);
  const result = runHook('stop-tests.mjs', {}, root);
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, /eslint[\s\S]*no-unused-vars/);
});

test('stop-tests blocks the reply when a changed file breaks a rule, unless the rule is skipped', () => {
  const root = makeProject({ 'django/manage.py': fakeManage });
  write(root, 'django/apps/crm/services.py', 'importo_fattura = 1\n');
  const result = runHook('stop-tests.mjs', {}, root);
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, /Rule check[\s\S]*G01[\s\S]*importo_fattura/);
  write(root, '.claude/fmc.json', JSON.stringify({ checkRules: { skipRules: ['G01'] } }));
  assert.equal(runHook('stop-tests.mjs', {}, root).status, 0);
});

test('stop-check allows only the serious stops in the maintenance profile (Q57)', () => {
  const root = makeProject({
    'HANDOFF.md': [
      '# Stato del lavoro',
      '## In corso',
      '- Fermata TEST: test_invoices rosso dopo 3 tentativi, fase 2b',
      '- Fermata DOMANDA: nome del menu Contratti o Accordi',
      '- Fermata: manca il permesso',
      '',
    ].join('\n'),
  });
  const first = JSON.parse(runScript('stop-check.mjs', ['--json'], root).stdout);
  assert.deepEqual(first.stops.map((s) => [s.code, s.allowed]), [['TEST', true], ['DOMANDA', true], ['', false]]);
  const maintenance = runScript('stop-check.mjs', ['--profile', 'manutenzione'], root);
  assert.equal(maintenance.status, 1);
  assert.match(maintenance.stdout, /REFUSED HANDOFF\.md:4 DOMANDA/);
  assert.match(maintenance.stdout, /1 allowed, 2 refused \(maintenance profile/);
  assert.equal(runScript('stop-check.mjs', [], makeProject({ 'HANDOFF.md': '## In corso\n' })).status, 0);
});
