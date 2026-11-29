// End-to-end tests for the hook scripts, run on Linux and Windows by .github/workflows/test.yml.
// Each test builds a throwaway project in a temp folder and feeds the hook its JSON payload.
// Run locally with: node --test tests/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const scripts = path.resolve(import.meta.dirname, '..', 'scripts');
const isWindows = process.platform === 'win32';
const today = new Date().toISOString().slice(0, 10);

/** Create a git repository with the given files and commit them. */
function makeProject(files = {}, { standardized = true } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'fmc-hooks-'));
  const all = { ...files };
  if (standardized) all['.claude/standards/VERSION'] = '0.0.0\n';
  for (const [name, content] of Object.entries(all)) {
    const file = path.join(root, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  const git = (...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  git('init', '-q');
  git('add', '-A');
  git('-c', 'user.email=test@example.com', '-c', 'user.name=test', 'commit', '-q', '-m', 'init');
  return root;
}

/** Run a hook script with a payload; the plugin data folder is pre-stamped so no skills update runs. */
function runHook(script, payload, root, extraEnv = {}) {
  const data = mkdtempSync(path.join(tmpdir(), 'fmc-data-'));
  writeFileSync(path.join(data, 'skills-update.json'), JSON.stringify({ day: today }));
  return spawnSync(process.execPath, [path.join(scripts, script)], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: root, CLAUDE_PLUGIN_DATA: data, CLAUDE_PLUGIN_ROOT: path.dirname(scripts), ...extraEnv },
  });
}

const write = (root, name, content) => {
  mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
  writeFileSync(path.join(root, name), content);
};

// A fake manage.py: exits with the code in FAIL_DJANGO, and fails if DB_ENGINE is set to 'postgres'.
const fakeManage = [
  'import os, sys',
  'if os.environ.get("DB_ENGINE") == "postgres":',
  '    print("would need PostgreSQL"); sys.exit(1)',
  'sys.exit(int(os.environ.get("FAIL_DJANGO", "0")))',
  '',
].join('\n');

// --- guard.mjs -------------------------------------------------------------------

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

test('guard blocks hard-coded secrets and allows settings read from .env', () => {
  const root = makeProject();
  const file = path.join(root, 'django/config/settings/base.py');
  const bad = runHook('guard.mjs', { tool_input: { file_path: file, content: 'SECRET_KEY = "abcdefghijklmnop"' } }, root);
  assert.equal(bad.status, 2, bad.stderr);
  const good = runHook('guard.mjs', { tool_input: { file_path: file, content: "SECRET_KEY = config('SECRET_KEY')" } }, root);
  assert.equal(good.status, 0, good.stderr);
});

// --- stop-tests.mjs: Django --------------------------------------------------------

test('stop-tests reports failing Django tests of the touched app', () => {
  const root = makeProject({ 'django/manage.py': fakeManage, 'django/apps/crm/apps.py': '' });
  write(root, 'django/apps/crm/models.py', 'x = 1\n');
  const result = runHook('stop-tests.mjs', {}, root, { FAIL_DJANGO: '1' });
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, /apps\.crm/);
});

test('stop-tests passes when Django tests pass and skips when stop_hook_active', () => {
  const root = makeProject({ 'django/manage.py': fakeManage, 'django/apps/crm/apps.py': '' });
  write(root, 'django/apps/crm/models.py', 'x = 1\n');
  assert.equal(runHook('stop-tests.mjs', {}, root).status, 0);
  assert.equal(runHook('stop-tests.mjs', { stop_hook_active: true }, root, { FAIL_DJANGO: '1' }).status, 0);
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

// --- stop-tests.mjs: Angular (the npm.cmd case on Windows) --------------------------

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

// --- post-edit.mjs -------------------------------------------------------------------

test('post-edit fixes Python style with ruff when ruff is installed', (t) => {
  const probe = spawnSync('ruff', ['--version']);
  if (probe.error) return t.skip('ruff not installed');
  const root = makeProject();
  write(root, 'django/apps/crm/models.py', 'import os\nx = 1\n');
  const result = runHook('post-edit.mjs', { tool_input: { file_path: path.join(root, 'django/apps/crm/models.py') } }, root);
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(readFileSync(path.join(root, 'django/apps/crm/models.py'), 'utf8'), /import os/);
});

// --- session-start.mjs ---------------------------------------------------------------

test('session-start warns when the project is not standardized yet', () => {
  const root = makeProject({ 'django/manage.py': '' }, { standardized: false });
  const result = runHook('session-start.mjs', {}, root);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /fmc:standardizza/);
});

test('session-start warns when the project rules are older than the plugin', () => {
  const root = makeProject({ 'django/manage.py': '' });
  const result = runHook('session-start.mjs', {}, root);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /fmc:aggiorna-standard/);
});
