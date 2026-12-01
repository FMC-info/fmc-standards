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

test('guard allows fake passwords in test helpers and factories', () => {
  const root = makeProject();
  for (const name of ['django/common/testing.py', 'django/apps/crm/factories.py', 'django/apps/crm/tests/test_api.py']) {
    const result = runHook('guard.mjs', { tool_input: { file_path: path.join(root, name), content: 'PASSWORD = "Str0ngPassw0rd!"' } }, root);
    assert.equal(result.status, 0, `${name}: ${result.stderr}`);
  }
});

test('guard blocks camelCase secrets in TypeScript but not public site keys', () => {
  const root = makeProject();
  const file = path.join(root, 'angular/src/app/core/config.ts');
  const bad = runHook('guard.mjs', { tool_input: { file_path: file, content: "const apiKey = 'abcd1234efgh5678';" } }, root);
  assert.equal(bad.status, 2, bad.stderr);
  const good = runHook('guard.mjs', { tool_input: { file_path: file, content: "const recaptchaSiteKey = '6LcAAAAAAAAAAAAAAAAAAAAA';" } }, root);
  assert.equal(good.status, 0, good.stderr);
});

// --- shell-guard.mjs -------------------------------------------------------------

const shell = (root, command, extra = {}) => runHook('shell-guard.mjs', { tool_name: 'Bash', tool_input: { command }, ...extra }, root);
const decision = (result) => (result.stdout ? JSON.parse(result.stdout).hookSpecificOutput.permissionDecision : null);

test('shell-guard blocks reading or writing the real .env', () => {
  const root = makeProject();
  assert.equal(shell(root, 'cat django/.env').status, 2);
  assert.equal(shell(root, 'echo A=1 >> .env').status, 2);
  assert.equal(shell(root, 'cp django/.env.example /tmp/x').status, 0);
});

test('shell-guard blocks changes to .claude/standards and committed migrations', () => {
  const root = makeProject({ 'django/apps/crm/migrations/0001_initial.py': 'x = 1\n' });
  assert.equal(shell(root, "sed -i 's/a/b/' .claude/standards/rules/django.md").status, 2);
  assert.equal(shell(root, "sed -i 's/x/y/' django/apps/crm/migrations/0001_initial.py").status, 2);
  assert.equal(shell(root, 'cat django/apps/crm/migrations/0001_initial.py').status, 0);
});

test('shell-guard blocks git add -A and force push, asks before committing on main', () => {
  const root = makeProject();
  assert.equal(shell(root, 'git add -A').status, 2);
  assert.equal(shell(root, 'git add .').status, 2);
  assert.equal(shell(root, 'git push --force origin feature').status, 2);
  assert.equal(shell(root, 'git add django/apps/crm/models.py').status, 0);
  spawnSync('git', ['branch', '-M', 'main'], { cwd: root });
  assert.equal(decision(shell(root, 'git commit -m "x"')), 'ask');
  assert.equal(decision(shell(root, 'git push origin main')), 'ask');
  assert.equal(decision(shell(root, 'git reset --hard HEAD~1')), 'ask');
});

test('shell-guard asks before anything that reaches production', () => {
  const root = makeProject();
  for (const command of [
    'git tag release-2026-12-01-1530',
    'git push origin release-2026-12-01-1530',
    'git push --tags',
    'ssh deploy@fmcprod01 ./update-site.sh fmcinfo',
    'scp dump.sql deploy@fmcprod01:/tmp/',
    'rsync -av dist/ deploy@fmcprod01:/srv/',
    'docker push ghcr.io/fmc-info/fmcinfo-backend:latest',
  ]) {
    assert.equal(decision(shell(root, command)), 'ask', command);
  }
  for (const command of ['git tag', 'git tag -l "release-*"', 'git describe --tags --abbrev=0', 'rsync -av a/ b/']) {
    assert.equal(decision(shell(root, command)), null, command);
  }
});

test('shell-guard lets a feature branch commit without asking', () => {
  const root = makeProject();
  spawnSync('git', ['checkout', '-q', '-b', 'feature/x'], { cwd: root });
  const result = shell(root, 'git commit -m "x"');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(decision(result), null);
});

test('shell-guard keeps read-only agents to reading commands', () => {
  const root = makeProject();
  const reviewer = { agent_type: 'fmc:reviewer', agent_id: 'r1' };
  assert.equal(shell(root, 'git diff main --stat | head -50', reviewer).status, 0);
  assert.equal(shell(root, 'grep -rn "TODO" django/ | wc -l', reviewer).status, 0);
  assert.equal(shell(root, 'echo x > notes.txt', reviewer).status, 2);
  assert.equal(shell(root, 'python manage.py migrate', reviewer).status, 2);
  assert.equal(shell(root, 'git checkout -b other', reviewer).status, 2);
  assert.equal(shell(root, 'find . -name "*.pyc" -delete', reviewer).status, 2);
  // A writing agent is not limited.
  assert.equal(shell(root, 'python manage.py migrate', { agent_type: 'fmc:backend' }).status, 0);
});

test('shell-guard blocks secrets typed into a command', () => {
  const root = makeProject();
  assert.equal(shell(root, 'export GITHUB_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123456789').status, 2);
});

// --- stop-tests.mjs: Django --------------------------------------------------------

test('stop-tests runs the whole Django suite for a change anywhere under django/', () => {
  // core/ has no apps.py under apps/: the old per-app selection skipped it entirely.
  const root = makeProject({ 'django/manage.py': fakeManage, 'django/core/views.py': 'x = 1\n' });
  write(root, 'django/core/views.py', 'x = 2\n');
  const result = runHook('stop-tests.mjs', {}, root, { FAIL_DJANGO: '1' });
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, /Django tests/);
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

// --- post-edit.mjs -------------------------------------------------------------------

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
