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

// --- shell-guard.mjs -------------------------------------------------------------

const shell = (root, command, extra = {}) => runHook('shell-guard.mjs', { tool_name: 'Bash', tool_input: { command }, ...extra }, root);
const decision = (result) => (result.stdout ? JSON.parse(result.stdout).hookSpecificOutput.permissionDecision : null);

test('shell-guard blocks reading or writing the real .env', () => {
  const root = makeProject();
  assert.equal(shell(root, 'cat django/.env').status, 2);
  assert.equal(shell(root, 'echo A=1 >> .env').status, 2);
  assert.equal(shell(root, 'cp django/.env.example /tmp/x').status, 0);
});

test('shell-guard lets commit messages name the .env file', () => {
  const root = makeProject();
  // The message only mentions the file: nothing reads or writes it.
  assert.equal(shell(root, 'git commit -m "Deny reading .env in settings.json"').status, 0);
  assert.equal(shell(root, "git commit -m 'Rules 0.7.3' -m 'Claude can no longer read .env'").status, 0);
  assert.equal(shell(root, "git commit -q -F - <<'EOF'\nRules 0.7.3\n\n- permissions.deny keeps .env private\nEOF").status, 0);
  // Still blocked: the file itself in the same command, or a script fed by a heredoc.
  assert.equal(shell(root, 'git commit -m "msg" && cat django/.env').status, 2);
  assert.equal(shell(root, 'git add django/.env && git commit -m "x"').status, 2);
  assert.equal(shell(root, "python3 - <<'EOF'\nprint(open('django/.env').read())\nEOF").status, 2);
  assert.equal(shell(root, "git commit -m x; python3 - <<'EOF'\nprint(open('.env').read())\nEOF").status, 2);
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
  for (const command of ['./update-site.sh fmcinfo 2026-12-01-1530-abc1234', 'bash update-site.sh fmcinfo', 'sudo ~/sites/update-site.sh fmcinfo']) {
    assert.equal(decision(shell(root, command)), 'ask', command);
  }
  for (const command of [
    'git tag',
    'git tag -l "release-*"',
    'git describe --tags --abbrev=0',
    'rsync -av a/ b/',
    'find . -name "update-site.sh" -not -path "./node_modules/*" | head',
    'cat docs/server/update-site.sh',
    'grep -n migrate deploy/update-site.sh',
  ]) {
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

test('shell-guard lets read-only agents use git -C and nested reading commands', () => {
  const root = makeProject();
  const reviewer = { agent_type: 'fmc:reviewer', agent_id: 'r1' };
  for (const command of [
    'git -C django diff main --stat',
    'git --no-pager diff main...HEAD',
    'git diff $(git merge-base main HEAD) --stat',
    'git diff "$(git merge-base main HEAD)"..HEAD -- django/ | head -200',
    'git log --oneline $(git describe --tags --abbrev=0 --match "release-*")..HEAD',
  ]) {
    assert.equal(shell(root, command, reviewer).status, 0, command);
  }
  for (const command of ['git diff $(rm -rf django)', 'cat $(python manage.py shell -c "x")', 'git -C django checkout -b x']) {
    assert.equal(shell(root, command, reviewer).status, 2, command);
  }
});

test('shell-guard judges git flags by subcommand for read-only agents', () => {
  const root = makeProject();
  const reviewer = { agent_type: 'fmc:reviewer', agent_id: 'r1' };
  // -M and -m mean "detect renames" and "show merges" for diff and log: reading.
  for (const command of [
    'git diff -M main...HEAD --stat',
    'git log -m --oneline -5',
    'git diff --find-renames main',
    'git branch -a',
    'git branch --contains main',
    'git branch --show-current',
    'git tag -l "release-*"',
    'git remote -v',
    'git config --get user.name',
    'git config user.name',
  ]) {
    assert.equal(shell(root, command, reviewer).status, 0, command);
  }
  // Creating, renaming or deleting refs, changing remotes or settings, writing a file: blocked.
  for (const command of [
    'git branch -M main',
    'git branch -d old',
    'git branch newbranch',
    'git tag release-2026-12-01-1200',
    'git remote add other https://example.com/x.git',
    'git config user.name x',
    'git diff --output=patch.txt main',
  ]) {
    assert.equal(shell(root, command, reviewer).status, 2, command);
  }
});

// --- plugin-version.mjs ----------------------------------------------------------

/** Runs plugin-version.mjs against a local server that publishes the given version (null = server down). */
async function checkVersion(published) {
  const { createServer } = await import('node:http');
  const server = createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ name: 'fmc', version: published }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  if (published === null) await new Promise((resolve) => server.close(resolve));
  const url = `http://127.0.0.1:${port}/plugin.json`;
  const { spawn } = await import('node:child_process');
  const child = spawn(process.execPath, [path.join(scripts, 'plugin-version.mjs')], {
    env: { ...process.env, CLAUDE_PLUGIN_ROOT: path.dirname(scripts), FMC_VERSION_URL: url },
  });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  const status = await new Promise((resolve) => child.on('close', resolve));
  if (published !== null) server.close();
  return { status, out };
}

test('plugin-version tells whether a newer plugin is on GitHub', async () => {
  const installed = JSON.parse(readFileSync(path.join(path.dirname(scripts), '.claude-plugin', 'plugin.json'), 'utf8')).version;
  const [major, minor] = installed.split('.').map(Number);
  assert.equal((await checkVersion(installed)).status, 0);
  assert.equal((await checkVersion('0.0.1')).status, 0);
  assert.equal((await checkVersion(`${major + 1}.0.0`)).status, 1);
  // Compared as numbers, not text: x.y.10 is newer than x.y.3 even though "10" < "3" as text.
  assert.equal((await checkVersion(`${major}.${minor}.10`)).status, 1);
  assert.equal((await checkVersion(null)).status, 2);
});

// --- read-guard.mjs --------------------------------------------------------------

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

test('shell-guard blocks bulk git add and commit -a', () => {
  const root = makeProject();
  for (const command of [
    'git status --porcelain | cut -c4- | xargs git add',
    'git diff --name-only | xargs -I{} git add {}',
    'git add $(git diff --name-only)',
    'git commit -am "phase 8"',
    'git commit --all -m "x"',
  ]) {
    assert.equal(shell(root, command).status, 2, command);
  }
  for (const command of ['git add django/a.py angular/src/b.ts', 'git commit -m "add a feature"', 'git commit --amend --no-edit']) {
    assert.equal(shell(root, command).status, 0, command);
  }
});

test('shell-guard checks .claude/standards command by command', () => {
  const root = makeProject();
  const plugin = path.resolve(scripts, '..').split(path.sep).join('/');
  // Allowed: reading, and copying from the plugin.
  for (const command of [
    'cat .claude/standards/django.md && sed -i "s/a/b/" django/apps/crm/models.py',
    'node .claude/standards/check-rules.mjs --all > /tmp/report.txt',
    `cp ${plugin}/rules/django.md .claude/standards/`,
    'cp .claude/standards/django.md /tmp/',
  ]) {
    assert.equal(shell(root, command).status, 0, command);
  }
  // Blocked: writing there, even with the plugin path somewhere else in the line.
  for (const command of [
    `ls ${plugin}/rules; sed -i "s/a/b/" .claude/standards/django.md`,
    'echo x >> .claude/standards/django.md',
    'cp /tmp/django.md .claude/standards/',
    'rm .claude/standards/ui.md',
  ]) {
    assert.equal(shell(root, command).status, 2, command);
  }
});

test('shell-guard recognises a copy from the plugin however the path is written', () => {
  const root = makeProject();
  const env = { CLAUDE_PLUGIN_ROOT: 'C:\\Users\\Oratore\\.claude\\plugins\\fmc' };
  const run = (command) => runHook('shell-guard.mjs', { tool_name: 'Bash', tool_input: { command } }, root, env).status;
  for (const source of [
    'C:/Users/Oratore/.claude/plugins/fmc/rules/VERSION',
    'C:\\Users\\Oratore\\.claude\\plugins\\fmc\\rules\\VERSION',
    '/c/Users/Oratore/.claude/plugins/fmc/rules/VERSION',
    'c:/users/oratore/.claude/plugins/fmc/rules/VERSION',
  ]) {
    assert.equal(run(`cp "${source}" .claude/standards/VERSION`), 0, source);
  }
  assert.equal(run('cp /c/Users/Oratore/Downloads/VERSION .claude/standards/VERSION'), 2);
});

test('rules/VERSION matches the plugin version', () => {
  const root = path.resolve(scripts, '..');
  const manifest = JSON.parse(readFileSync(path.join(root, '.claude-plugin', 'plugin.json'), 'utf8'));
  assert.equal(readFileSync(path.join(root, 'rules', 'VERSION'), 'utf8').trim(), manifest.version);
});

test('shell-guard blocks secrets typed into a command', () => {
  const root = makeProject();
  assert.equal(shell(root, 'export GITHUB_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123456789').status, 2);
  assert.equal(shell(root, "printf 'SECRET_KEY=8f3kd92jf83kd0s9d8f7g6h5j4k3\\n' > django/config/local.env").status, 2);
  assert.equal(shell(root, 'export DB_PASSWORD=Sup3rS3cretPassw0rd').status, 2);
  assert.equal(shell(root, 'SECRET_KEY=ci-not-a-real-secret python manage.py test').status, 0);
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

// --- ESLint on Angular files ----------------------------------------------------------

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

// --- check-rules.mjs ------------------------------------------------------------------

function checkRules(root, extraArgs = []) {
  const result = spawnSync(process.execPath, [path.join(scripts, 'check-rules.mjs'), '--json', ...extraArgs], { cwd: root, encoding: 'utf8' });
  return { status: result.status, report: JSON.parse(result.stdout || '{}'), stderr: result.stderr };
}
const rulesOf = (report) => report.findings.map((f) => `${f.rule}:${f.file}`);

test('check-rules finds Italian names and the other fixed-pattern violations', () => {
  const root = makeProject({ 'django/manage.py': '' });
  write(root, 'django/apps/crm/services.py', 'def calcola_totale(importo_fattura):\n    return importo_fattura\n');
  write(root, 'django/apps/crm/api/serializers.py', 'class S:\n    class Meta:\n        fields = "__all__"\n');
  write(root, 'django/apps/crm/views.py', 'import os\nKEY = os.environ["KEY"]\n');
  write(root, 'angular/src/app/features/crm/crm.ts', "import { x } from '../shared/x';\nlet nomeCliente: any = 1;\n");
  write(root, 'angular/src/app/features/crm/crm.html', '<button (click)="go()">Vai</button>\n');
  write(root, 'angular/src/app/features/crm/crm.scss', '.card { color: #ff0000; }\n');
  write(root, 'angular/src/index.html', '<script src="https://cdn.example.com/x.js"></script>\n');
  const { status, report } = checkRules(root);
  assert.equal(status, 1);
  const found = rulesOf(report);
  for (const expected of [
    'G01:django/apps/crm/services.py',
    'D13:django/apps/crm/api/serializers.py',
    'E03:django/apps/crm/views.py',
    'A05:angular/src/app/features/crm/crm.ts',
    'A11:angular/src/app/features/crm/crm.ts',
    'G01:angular/src/app/features/crm/crm.ts',
    'A09:angular/src/app/features/crm/crm.html',
    'S04:angular/src/app/features/crm/crm.scss',
    'S02:angular/src/app/features/crm/crm.scss',
    'I02:angular/src/index.html',
  ]) {
    assert.ok(found.includes(expected), `missing ${expected} in ${found.join(', ')}`);
  }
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

test('stop-tests blocks the reply when a changed file breaks a rule, unless the rule is skipped', () => {
  const root = makeProject({ 'django/manage.py': fakeManage });
  write(root, 'django/apps/crm/services.py', 'importo_fattura = 1\n');
  const result = runHook('stop-tests.mjs', {}, root);
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, /Rule check[\s\S]*G01[\s\S]*importo_fattura/);
  write(root, '.claude/fmc.json', JSON.stringify({ checkRules: { skipRules: ['G01'] } }));
  assert.equal(runHook('stop-tests.mjs', {}, root).status, 0);
});

// --- templates/django/docker-entrypoint.sh (runs inside the Linux container) ---------

function runEntrypoint(env, { installed = ['gunicorn', 'daphne'] } = {}) {
  const bin = mkdtempSync(path.join(tmpdir(), 'fmc-bin-'));
  const log = path.join(bin, 'calls.log');
  for (const name of ['python', ...installed]) {
    writeFileSync(path.join(bin, name), `#!/bin/sh\necho "${name} $*" >> "${log}"\n`, { mode: 0o755 });
  }
  const script = path.resolve(import.meta.dirname, '..', 'templates', 'django', 'docker-entrypoint.sh');
  const result = spawnSync('sh', [script], { encoding: 'utf8', env: { PATH: `${bin}:/usr/bin:/bin`, ...env } });
  let calls = '';
  try {
    calls = readFileSync(log, 'utf8');
  } catch {
    calls = '';
  }
  return { ...result, calls };
}

test('entrypoint starts gunicorn by default, after migrate and collectstatic', (t) => {
  if (isWindows) return t.skip('runs in the Linux container');
  const result = runEntrypoint({});
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.calls, /python manage\.py migrate --noinput\n.*createcachetable\n.*collectstatic --noinput\n.*clearsessions\ngunicorn config\.wsgi:application --bind 0\.0\.0\.0:8000 --workers 3/s);
  // P14: the access log never writes the query string or the referer (tokens in links).
  const gunicornLine = result.calls.split('\n').find((line) => line.startsWith('gunicorn'));
  assert.match(gunicornLine, /--access-logformat .*%\(U\)s/);
  assert.doesNotMatch(gunicornLine, /%\((q|r|f)\)s/);
});

test('entrypoint starts daphne when APP_SERVER=daphne and skips migrations on request', (t) => {
  if (isWindows) return t.skip('runs in the Linux container');
  const result = runEntrypoint({ APP_SERVER: 'daphne', APP_PORT: '9000', RUN_MIGRATIONS: 'False' });
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.calls, /migrate/);
  assert.match(result.calls, /daphne --bind 0\.0\.0\.0 --port 9000 --proxy-headers config\.asgi:application/);
});

test('entrypoint stops when the chosen server is unknown or not installed', (t) => {
  if (isWindows) return t.skip('runs in the Linux container');
  const missing = runEntrypoint({ APP_SERVER: 'daphne' }, { installed: ['gunicorn'] });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /not installed: add it to requirements\.txt/);
  const unknown = runEntrypoint({ APP_SERVER: 'uwsgi' }, { installed: ['gunicorn', 'daphne', 'uwsgi'] });
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /must be 'gunicorn' or 'daphne'/);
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
