// End-to-end tests for the hook scripts, run on Linux and Windows by .github/workflows/test.yml.
// Each test builds a throwaway project in a temp folder and feeds the hook its JSON payload.
// Run locally with: node --test tests/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import os, { tmpdir } from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const scripts = path.resolve(import.meta.dirname, '..', 'scripts');
const isWindows = process.platform === 'win32';
const today = new Date().toISOString().slice(0, 10);

/** Create a git repository with the given files and commit them. */
const findBrowserForTest = () => {
  const env = process.env;
  return [
    path.join(env.PROGRAMFILES ?? '', 'Google/Chrome/Application/chrome.exe'),
    path.join(env['PROGRAMFILES(X86)'] ?? '', 'Google/Chrome/Application/chrome.exe'),
    path.join(env.LOCALAPPDATA ?? '', 'Google/Chrome/Application/chrome.exe'),
    path.join(env['PROGRAMFILES(X86)'] ?? '', 'Microsoft/Edge/Application/msedge.exe'),
    path.join(env.PROGRAMFILES ?? '', 'Microsoft/Edge/Application/msedge.exe'),
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  ].find((p) => p && existsSync(p));
};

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
  // Without a verification in HANDOFF.md, main is blocked (Q24); the verified case is tested below.
  assert.equal(shell(root, 'git push origin main').status, 2);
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

test('shell-guard: a read-only agent never reads the real .env, and a | inside quotes is not a pipe (G06, B-10)', () => {
  const root = makeProject({ 'django/.env.example': 'X=1\n', 'docs/a.md': '### x\n' });
  write(root, 'django/.env', 'SECRET_KEY=real\n');
  for (const agent of ['fmc:explorer', 'fmc:auditor', 'fmc:reviewer', 'fmc:domain-reviewer']) {
    const who = { agent_type: agent, agent_id: 'a1' };
    // Reading commands, but of the real .env: blocked like for everyone (they used to pass).
    for (const command of ['cat django/.env', 'grep SECRET django/.env', 'grep -rn SECRET django']) {
      assert.equal(shell(root, command, who).status, 2, `${agent}: ${command}`);
    }
    // A pattern with | inside quotes is one grep, not a second command.
    for (const command of [`grep -nE '^###|^## ' docs/a.md`, 'grep -E "a|b" docs/a.md', 'grep -n "^###" docs/a.md | head -5']) {
      assert.equal(shell(root, command, who).status, 0, `${agent}: ${command}`);
    }
    assert.equal(shell(root, `grep -E 'a' docs/a.md | rm -rf docs`, who).status, 2);
  }
});

test('shell-guard lets a command check whether a .env exists, never read it (G06, B-8)', () => {
  const root = makeProject();
  write(root, 'django/.env', 'SECRET_KEY=real\n');
  for (const command of ['ls django/.env', 'ls -la django/.env', 'test -e django/.env && echo yes', 'test -f django/.env || echo missing', '[ -f django/.env ] && echo y', 'if [ -f django/.env ]; then echo y; fi', '[[ -f django/.env ]] && echo y', 'Test-Path django\\.env']) {
    assert.equal(shell(root, command).status, 0, command);
  }
  for (const command of ['ls django/.env; cat django/.env', '[ -f django/.env ] && source django/.env', 'ls django/.env | xargs cat', 'ls django/.env | head', 'test -e django/.env > out.txt', 'test -e $(cat django/.env)', 'f=django/.env; cat $f', 'stat django/.env']) {
    const res = shell(root, command);
    assert.equal(res.status, 2, command);
    assert.match(res.stderr, /Only whether it exists can be checked/);
  }
});

test('fmc:executor stops before any push; the coordinator pushes the std/ branch (C12, Q26)', () => {
  const root = makeProject({ 'HANDOFF.md': '# Handoff\n', 'docs/standardizzazione.md': '# Standardizzazione\n\nStato: in corso\n' });
  const executor = { agent_type: 'fmc:executor', agent_id: 'e1' };
  const blocked = shell(root, 'git push -u origin std/2-backend', executor);
  assert.equal(blocked.status, 2);
  assert.match(blocked.stderr, /stops before the push/);
  // The coordinator (main session) pushes the branch after the approval.
  assert.equal(shell(root, 'git push -u origin std/2-backend').status, 0);
  assert.equal(shell(root, 'git commit -m "Phase 3: permissions table"', executor).status, 0);
  assert.equal(shell(root, 'gh run list --branch std/2-backend --limit 1', executor).status, 0);
  assert.equal(shell(root, 'git push origin std/2-backend:main', executor).status, 2);
  assert.equal(shell(root, 'git push origin HEAD:main', executor).status, 2);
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
  const [major, minor, patch] = installed.split('.').map(Number);
  assert.equal((await checkVersion(installed)).status, 0);
  assert.equal((await checkVersion('0.0.1')).status, 0);
  assert.equal((await checkVersion(`${major + 1}.0.0`)).status, 1);
  // Compared as numbers, not text: a patch one higher is newer even when it gains a digit
  // (x.y.10 after x.y.9, though "10" < "9" as text).
  assert.equal((await checkVersion(`${major}.${minor}.${patch + 1}`)).status, 1);
  assert.equal((await checkVersion(`${major}.${minor}.${Math.max(patch + 1, 10) * 10}`)).status, 1);
  assert.equal((await checkVersion(null)).status, 2);
});

// --- fmc-check.mjs ---------------------------------------------------------------

/** A project whose commands are small fakes, so the test runs anywhere in a few seconds. */
function fakeChecksProject({ djangoFails = false, lintFails = false, noTests = false } = {}) {
  const say = (text, code = 0) => `node say.js "${text}" ${code}`;
  return makeProject({
    'django/manage.py': [
      'import os',
      'import sys',
      '',
      'cmd = sys.argv[1]',
      'if cmd == "makemigrations":',
      '    print("No changes detected")',
      'elif cmd == "test":',
      ...(noTests ? ['    print("Ran 0 tests in 0.000s")', '    print()', '    print("NO TESTS RAN")', '    sys.exit(0)'] : []),
      '    if os.environ.get("FMC_FAKE_FAIL") or os.environ.get("DB_ENGINE") == "postgres":',
      '        print("FAIL: test_total (crm.tests.QuoteTests)")',
      '        print("AssertionError: 10 != 12")',
      '        print("Ran 3 tests in 0.1s")',
      '        print("FAILED (failures=1)")',
      '        sys.exit(1)',
      '    print("Ran 3 tests in 0.1s")',
      '    print()',
      '    print("OK")',
      '',
    ].join('\n'),
    'angular/say.js': 'console.log(process.argv[2]);\nprocess.exit(Number(process.argv[3]));\n',
    '.claude/fmc.json': JSON.stringify({ djangoTestEnv: djangoFails ? { FMC_FAKE_FAIL: '1' } : {} }),
    'angular/node_modules/.keep': '',
    'angular/package.json': JSON.stringify({
      scripts: {
        lint: lintFails ? say('src/app/x.ts 3:1 error Unexpected any', 1) : say('All files pass linting.'),
        'format:check': say('All matched files use Prettier code style!'),
        test: say('Tests  12 passed (12)'),
        build: say('Application bundle generation complete.'),
      },
    }),
  });
}

function fmcCheck(root, args = []) {
  return spawnSync(process.execPath, [path.join(scripts, 'fmc-check.mjs'), ...args], { cwd: root, encoding: 'utf8' });
}

test('fmc-check runs every check and prints one line each', () => {
  const root = fakeChecksProject();
  const res = fmcCheck(root);
  assert.equal(res.status, 0, res.stdout);
  assert.match(res.stdout, /PASS Django tests: Ran 3 tests in 0\.1s - OK/);
  assert.match(res.stdout, /PASS migrations: No changes detected/);
  assert.match(res.stdout, /PASS lint: All files pass linting\./);
  assert.match(res.stdout, /PASS Angular tests: Tests\s+12 passed/);
  assert.match(res.stdout, /PASS build: Application bundle generation complete/);
  assert.match(res.stdout, /PASS check-rules: check-rules: \d+ files checked, 0 errors/);
  // ruff may not be installed where the tests run: then the check is skipped, never failed.
  assert.match(res.stdout, /(PASS|SKIP) ruff check/);
});

test('fmc-check fails when Django ran zero tests, even with exit code 0 (D55)', () => {
  const root = fakeChecksProject({ noTests: true });
  const res = fmcCheck(root, ['--json']);
  assert.equal(res.status, 1, res.stdout);
  const tests = JSON.parse(res.stdout).results.find((r) => r.name === 'Django tests');
  assert.equal(tests.status, 'FAIL');
  assert.match(tests.summary, /no Django test ran \(Ran 0 tests\)/);
});

test('fmc-check reports failures with the essential lines only', () => {
  const root = fakeChecksProject({ djangoFails: true, lintFails: true });
  const res = fmcCheck(root, ['--json']);
  assert.equal(res.status, 1);
  const report = JSON.parse(res.stdout);
  const tests = report.results.find((r) => r.name === 'Django tests');
  assert.equal(tests.status, 'FAIL');
  assert.equal(tests.summary, 'Ran 3 tests in 0.1s - FAILED (failures=1)');
  assert.match(tests.details, /AssertionError: 10 != 12/);
  assert.equal(report.results.find((r) => r.name === 'lint').status, 'FAIL');
  // --only limits the run to one side.
  const back = JSON.parse(fmcCheck(root, ['--only', 'frontend', '--json']).stdout);
  assert.ok(back.results.every((r) => !['Django tests', 'migrations', 'check-rules'].includes(r.name)));
});

test('fmc-check runs backend and frontend at the same time, and --serial one after the other (X15)', () => {
  // Each fake check writes when it starts and ends: overlapping intervals mean the lanes ran together.
  const stamp = (name) => `node stamp.js ${name}`;
  const root = makeProject({
    'django/manage.py': [
      'import subprocess, sys',
      'if sys.argv[1] == "test":',
      '    subprocess.run(["node", "../angular/stamp.js", "django"], check=True)',
      '    print("Ran 1 test in 0.1s")',
      '    print()',
      '    print("OK")',
      'else:',
      '    print("No changes detected")',
      '',
    ].join('\n'),
    'angular/stamp.js': [
      "const fs = require('node:fs');",
      "const path = require('node:path');",
      "const log = path.join(__dirname, '..', 'stamps.log');",
      "fs.appendFileSync(log, `${process.argv[2]} start ${Date.now()}\\n`);",
      "const end = Date.now() + 1500;",
      'while (Date.now() < end) {}',
      "fs.appendFileSync(log, `${process.argv[2]} end ${Date.now()}\\n`);",
      "console.log('Application bundle generation complete.');",
      '',
    ].join('\n'),
    'angular/node_modules/.keep': '',
    'angular/package.json': JSON.stringify({ scripts: { build: stamp('angular') } }),
  });
  const intervals = () => {
    const rows = readFileSync(path.join(root, 'stamps.log'), 'utf8').trim().split('\n').map((l) => l.split(' '));
    const at = (who, what) => Number(rows.find((r) => r[0] === who && r[1] === what)[2]);
    return { django: [at('django', 'start'), at('django', 'end')], angular: [at('angular', 'start'), at('angular', 'end')] };
  };
  const overlap = ({ django, angular }) => django[0] < angular[1] && angular[0] < django[1];

  const together = fmcCheck(root, ['--no-audit', '--no-rules', '--json']);
  const report = JSON.parse(together.stdout);
  // The report keeps the order of the checks, not the order in which they finished.
  assert.deepEqual(
    // (ruff may or may not be installed where the tests run: only these three are compared.)
    report.results.map((r) => r.name).filter((n) => ['migrations', 'Django tests', 'build'].includes(n)),
    ['migrations', 'Django tests', 'build'],
  );
  assert.ok(overlap(intervals()), 'backend and frontend should overlap');

  rmSync(path.join(root, 'stamps.log'));
  const serial = JSON.parse(fmcCheck(root, ['--no-audit', '--no-rules', '--serial', '--json']).stdout);
  assert.equal(serial.passed, report.passed);
  assert.ok(!overlap(intervals()), '--serial should not overlap');
});

test('fmc-check skips the dependency audits when they cannot run, without failing (X14)', () => {
  // No requirements.txt: no pip-audit step; no package-lock.json: npm audit cannot run, so SKIP.
  const root = fakeChecksProject();
  const report = JSON.parse(fmcCheck(root, ['--json']).stdout);
  const npmAudit = report.results.find((r) => r.name === 'npm audit');
  assert.equal(npmAudit.status, 'SKIP', JSON.stringify(npmAudit));
  assert.equal(report.results.find((r) => r.name === 'pip-audit'), undefined);
  assert.equal(report.passed, true);
  // --no-audit leaves them out.
  const without = JSON.parse(fmcCheck(root, ['--no-audit', '--json']).stdout);
  assert.ok(!without.results.some((r) => /audit/.test(r.name)));
});

test('fmc-check pip-audit: auditIgnore with reason and date, expired and stale entries (B-12)', { skip: isWindows && 'fake pip-audit as a shell script' }, () => {
  const report = {
    dependencies: [
      { name: 'django', version: '5.2.1', vulns: [{ id: 'PYSEC-2026-1', aliases: ['CVE-2026-1111'], fix_versions: ['5.2.2'] }] },
      { name: 'pillow', version: '11.0.0', vulns: [{ id: 'GHSA-aaaa', aliases: [], fix_versions: ['11.1.0'] }] },
      { name: 'requests', version: '2.32.0', vulns: [] },
    ],
    fixes: [],
  };
  const project = (auditIgnore) => {
    const root = fakeChecksProject();
    write(root, 'django/requirements.txt', 'django==5.2.1\n');
    write(root, '.claude/fmc.json', JSON.stringify({ auditIgnore }));
    write(root, 'django/.venv/bin/pip-audit', `#!/bin/sh\ncat <<'JSON'\n${JSON.stringify(report)}\nJSON\nexit 1\n`);
    spawnSync('chmod', ['+x', path.join(root, 'django/.venv/bin/pip-audit')]);
    return JSON.parse(fmcCheck(root, ['--only', 'backend', '--json']).stdout).results.find((r) => r.name === 'pip-audit');
  };
  // Both accepted: an ID (old form) and an alias with reason and date. PASS.
  const accepted = project(['GHSA-aaaa', { id: 'CVE-2026-1111', reason: 'admin only', until: '2999-01-01' }]);
  assert.equal(accepted.status, 'PASS', JSON.stringify(accepted));
  assert.match(accepted.summary, /2 accepted in auditIgnore/);
  // Past its date: the vulnerability counts again, and the summary says why.
  const expired = project(['GHSA-aaaa', { id: 'PYSEC-2026-1', reason: 'removed in part 6', until: '2026-01-01' }]);
  assert.equal(expired.status, 'FAIL');
  assert.match(expired.summary, /Found 1 known vulnerabilities in 1 packages: django 5\.2\.1: PYSEC-2026-1/);
  assert.match(expired.summary, /auditIgnore PYSEC-2026-1 expired on 2026-01-01 \(removed in part 6\)/);
  // An accepted ID the report no longer has: still PASS, with the entry to remove.
  const stale = project(['GHSA-aaaa', 'PYSEC-2026-1', 'GHSA-gone']);
  assert.equal(stale.status, 'PASS');
  assert.match(stale.summary, /auditIgnore no longer needed, remove: GHSA-gone/);
  // Nothing accepted: both vulnerabilities fail the check.
  assert.match(project([]).summary, /Found 2 known vulnerabilities in 2 packages/);
});

test('fmc-check says when there is nothing to check', () => {
  const root = makeProject({ 'README.md': 'x' });
  assert.equal(fmcCheck(root).status, 2);
});

// --- check-production.mjs -------------------------------------------------------------

function checkProduction(root, extraArgs = []) {
  const res = spawnSync(process.execPath, [path.join(scripts, 'check-production.mjs'), '--json', ...extraArgs], { cwd: root, encoding: 'utf8' });
  return { status: res.status, report: JSON.parse(res.stdout) };
}

const goodNginx = [
  '# $request and $proxy_add_x_forwarded_for in a comment are fine',
  "log_format site_noquery '$remote_addr [$time_local] \"$request_method $uri $server_protocol\" $status';",
  'server {',
  '    location /api/ { proxy_set_header X-Forwarded-For $remote_addr; }',
  '}',
  '',
].join('\n');
const goodDockerfile = 'FROM python:3.14-slim AS build\nRUN pip wheel .\nFROM python:3.14-slim\nARG REVISION\nLABEL org.opencontainers.image.revision=$REVISION\nRUN useradd app\nUSER app\n';
const goodFrontendDockerfile = 'FROM node:24 AS builder\nRUN npm ci\nFROM alpine:3.24\nARG REVISION\nLABEL org.opencontainers.image.revision=$REVISION\nCOPY --from=builder /app/dist /frontend\nCMD ["sh", "-c", "find /output -mindepth 1 -delete && cp -r /frontend/. /output/"]\n';

test('check-production accepts a correct production configuration (X18)', () => {
  const root = makeProject({
    'NGINX.CONF': goodNginx,
    'django/manage.py': '',
    'django/Dockerfile': goodDockerfile,
    'django/.dockerignore': '__pycache__/\n.env\n',
    'angular/Dockerfile': goodFrontendDockerfile,
    'angular/.dockerignore': 'node_modules/\n**/*.env\n',
    '.github/workflows/ci.yml': 'jobs:\n  test:\n    runs-on: ubuntu-latest\n',
    'deploy/compose.yml': 'services:\n  site-backend:\n    image: ghcr.io/fmc-info/site-backend:${IMAGE_TAG}\n',
  });
  const { status, report } = checkProduction(root, ['--no-deploy-check']);
  assert.equal(status, 0, JSON.stringify(report));
  assert.deepEqual(report.findings, []);
});

test('check-production finds the forbidden nginx variables, a root backend and a .env in the image (X18)', () => {
  const root = makeProject({
    'nginx.conf': [
      "log_format bad '$remote_addr \"$request\" $http_referer'",
      "               ' $args';",
      'location / { proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for; }',
      '',
    ].join('\n'),
    'django/manage.py': '',
    'django/Dockerfile': 'FROM python:3.14-slim AS build\nUSER app\nFROM python:3.14-slim\nRUN true\n',
    'django/.dockerignore': '.env\n!.env\n',
    'angular/Dockerfile': 'FROM node:24\n',
  });
  const { status, report } = checkProduction(root, ['--no-deploy-check']);
  assert.equal(status, 1);
  const found = report.findings.map((f) => `${f.rule}:${f.file}:${f.line}:${f.message.split(' ').slice(0, 3).join(' ')}`).sort();
  assert.deepEqual(found, [
    'P02:django/Dockerfile:3:The last stage',
    'P05:angular/Dockerfile:1:The last stage',
    'P05:django/Dockerfile:3:The last stage',
    'P07:angular/.dockerignore:1:Missing: without it',
    'P07:django/.dockerignore:1:It does not',
    'P14:nginx.conf:1:log_format writes $args:',
    'P14:nginx.conf:1:log_format writes $http_referer:',
    'P14:nginx.conf:1:log_format writes $request:',
    'P14:nginx.conf:3:X-Forwarded-For from $proxy_add_x_forwarded_for:',
  ]);
});

test('check-production: no inline script or handler in index.html, no inlined critical CSS (A23)', () => {
  const angularJson = (production) => JSON.stringify({ projects: { site: { architect: { build: { options: {}, configurations: { production } } } } } }, null, 2);
  const good = makeProject({
    'angular/src/index.html': '<!doctype html>\n<!-- <script>alert(1)</script> in a comment -->\n<script src="x.js"></script>\n<body><app-root></app-root></body>\n',
    'angular/angular.json': angularJson({ optimization: { scripts: true, styles: { minify: true, inlineCritical: false }, fonts: true } }),
  });
  assert.deepEqual(checkProduction(good, ['--no-deploy-check']).report.findings.filter((f) => f.rule === 'A23'), []);
  const bad = makeProject({
    'angular/src/index.html': '<!doctype html>\n<script>window.x = 1;</script>\n<link rel="stylesheet" href="a.css" media="print" onload="this.media=\'all\'">\n',
    'angular/angular.json': angularJson({ outputHashing: 'all' }),
  });
  const found = checkProduction(bad, ['--no-deploy-check']).report.findings.filter((f) => f.rule === 'A23').map((f) => `${f.file}:${f.line}`).sort();
  assert.deepEqual(found, ['angular/angular.json:8', 'angular/src/index.html:2', 'angular/src/index.html:3']);
  // optimization: false (no inlining at all) and styles: false are fine too.
  for (const production of [{ optimization: false }, { optimization: { styles: false } }]) {
    const root = makeProject({ 'angular/angular.json': angularJson(production) });
    assert.deepEqual(checkProduction(root, ['--no-deploy-check']).report.findings.filter((f) => f.rule === 'A23'), [], JSON.stringify(production));
  }
});

test('check-production finds latest images and a frontend copy that leaves old files (P05, P03)', () => {
  const root = makeProject({
    'django/Dockerfile': goodDockerfile,
    'django/.dockerignore': '.env\n',
    'angular/Dockerfile': goodFrontendDockerfile.replace('find /output -mindepth 1 -delete && ', ''),
    'angular/.dockerignore': '.env\n',
    '.github/workflows/release.yml': 'jobs:\n  images:\n    runs-on: ubuntu-latest\n    steps:\n      # never :latest in a comment counts\n      - run: docker push ghcr.io/fmc-info/site-backend:latest\n',
    'compose.yml': 'services:\n  site-frontend:\n    image: ghcr.io/fmc-info/site-frontend:latest\n',
  });
  const { status, report } = checkProduction(root, ['--no-deploy-check']);
  assert.equal(status, 1);
  const found = report.findings.map((f) => `${f.rule}:${f.file}:${f.line}`).sort();
  assert.deepEqual(found, ['P03:angular/Dockerfile:7', 'P05:.github/workflows/release.yml:6', 'P05:compose.yml:3']);
});

test('check-production runs check --deploy with a fake .env from .env.example, never the real one (X18)', () => {
  // A fake decouple and manage.py: manage.py prints what it received and fails like Django on a bad value.
  const root = makeProject({
    'django/decouple.py': [
      'class RepositoryEnv:',
      '    def __init__(self, path):',
      '        self.data = dict(l.split("=", 1) for l in open(path).read().splitlines() if "=" in l)',
      'class Config:',
      '    def __init__(self, repository):',
      '        self.repository = repository',
      '    def __call__(self, key):',
      '        if key not in self.repository.data:',
      '            raise Exception(f"UndefinedValueError: {key} not found. Declare it as envvar or define a default value.")',
      '        return self.repository.data[key]',
      'def config(key):',
      '    return open(".env").read()',
      '',
    ].join('\n'),
    'django/manage.py': [
      'import os, sys',
      'import decouple',
      'assert sys.argv[1:] == ["check", "--deploy", "--fail-level", "WARNING"], sys.argv',
      'assert os.environ["DJANGO_SETTINGS_MODULE"] == "config.settings.prod"',
      'cfg = decouple.config',
      'assert len(cfg("SECRET_KEY")) >= 50 and cfg("DEBUG") == "False" and cfg("DB_ENGINE") == ""',
      'assert "real-secret" not in str(cfg.repository.data)',
      'cfg("EMAIL_HOST_USER")',
      'if cfg("SECURE_SSL_REDIRECT") != "True":',
      '    print("?: (security.W008) Your SECURE_SSL_REDIRECT setting is not set to True.")',
      '    print("System check identified 1 issue (0 silenced).")',
      '    sys.exit(1)',
      'print("System check identified no issues (0 silenced).")',
      '',
    ].join('\n'),
    'django/.env': 'SECRET_KEY=real-secret\n',
    'django/.env.example': '# example\nSECRET_KEY=change-me\nDEBUG=True\nSECURE_SSL_REDIRECT=False\n',
  });
  const missing = checkProduction(root);
  assert.equal(missing.status, 1);
  assert.match(missing.report.findings[0].message, /EMAIL_HOST_USER is required by the settings but missing from \.env\.example/);

  write(root, 'django/.env.example', '# example\nSECRET_KEY=change-me\nDEBUG=True\nEMAIL_HOST_USER=me@example.test\nSECURE_SSL_REDIRECT=False\n');
  const warned = checkProduction(root);
  assert.equal(warned.status, 1);
  assert.deepEqual(warned.report.findings.map((f) => f.message), ['check --deploy: ?: (security.W008) Your SECURE_SSL_REDIRECT setting is not set to True.']);

  write(root, 'django/.env.example', 'SECRET_KEY=x\nEMAIL_HOST_USER=me@example.test\nSECURE_SSL_REDIRECT=True\n');
  const ok = checkProduction(root);
  assert.equal(ok.status, 0, JSON.stringify(ok.report));
});

test('check-production refuses real-looking secrets in .env.example and accepts placeholders (E02)', () => {
  const root = makeProject({
    'django/.env.example': [
      'SECRET_KEY=cambia-questa-chiave-con-una-lunga-stringa-casuale',
      'DB_PASSWORD=password_db',
      'SETTINGS_ENCRYPTION_KEY=genera-una-chiave-fernet',
      'RECAPTCHA_SITE_KEY=6LcAbCdEfGhIjKlMnOpQrStUvWxYz0123456789',
      'PASSWORD_MIN_LENGTH=12',
      'FIELD_ENCRYPTION_KEY=Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5MDEyMzQ1Njc4OTA=',
      "EMAIL_HOST_PASSWORD='q7Xr2mPz9LkW4vNb8TcY'",
      'STRIPE_WEBHOOK=whsec_9f8e7d6c5b4a3f2e1d0c9b8a',
      '',
    ].join('\n'),
  });
  const e02 = (r) => r.report.findings.filter((f) => f.rule === 'E02').map((f) => `${f.line}:${f.message.split(' ')[0]}`);
  // Placeholders, a public site key and non-secret names pass; a Fernet key and a random password do not.
  assert.deepEqual(e02(checkProduction(root, ['--no-deploy-check'])), ['6:FIELD_ENCRYPTION_KEY', '7:EMAIL_HOST_PASSWORD']);
  // A secret with another name is declared in .claude/fmc.json.
  write(root, '.claude/fmc.json', JSON.stringify({ checkProduction: { secretKeys: ['STRIPE_WEBHOOK'] } }));
  assert.deepEqual(e02(checkProduction(root, ['--no-deploy-check'])), ['6:FIELD_ENCRYPTION_KEY', '7:EMAIL_HOST_PASSWORD', '8:STRIPE_WEBHOOK']);
});

test('check-production generates the secrets of the fake .env: a valid Fernet key from a placeholder (D08, E02)', () => {
  const root = makeProject({
    'django/decouple.py': [
      'class RepositoryEnv:',
      '    def __init__(self, path):',
      '        self.data = dict(l.split("=", 1) for l in open(path).read().splitlines() if "=" in l)',
      'class Config:',
      '    def __init__(self, repository):',
      '        self.repository = repository',
      '    def __call__(self, key):',
      '        return self.repository.data[key]',
      'def config(key):',
      '    raise SystemExit("real .env read")',
      '',
    ].join('\n'),
    'django/manage.py': [
      'import base64, decouple',
      'cfg = decouple.config',
      '# Like Fernet(key): 32 bytes in url-safe base64.',
      'assert len(base64.urlsafe_b64decode(cfg("SETTINGS_ENCRYPTION_KEY"))) == 32, cfg("SETTINGS_ENCRYPTION_KEY")',
      'assert cfg("DB_PASSWORD") != "password_db" and len(cfg("SECRET_KEY")) >= 50',
      'assert cfg("SITE_NAME") == "Demo"',
      'print("System check identified no issues (0 silenced).")',
      '',
    ].join('\n'),
    'django/.env.example': 'SECRET_KEY=change-me\nSETTINGS_ENCRYPTION_KEY=genera-una-chiave-fernet\nDB_PASSWORD=password_db\nSITE_NAME=Demo\n',
  });
  const res = checkProduction(root);
  assert.equal(res.status, 0, JSON.stringify(res.report));
});

test('fmc-check runs check-production only for projects with django/Dockerfile (X18)', () => {
  const root = fakeChecksProject();
  const before = JSON.parse(fmcCheck(root, ['--no-audit', '--json']).stdout);
  assert.equal(before.results.find((r) => r.name === 'check-production'), undefined);
  write(root, 'django/Dockerfile', goodDockerfile);
  write(root, 'django/.dockerignore', '.env\n');
  const after = JSON.parse(fmcCheck(root, ['--no-audit', '--json']).stdout);
  const step = after.results.find((r) => r.name === 'check-production');
  // No .env.example: the deploy check cannot build its fake .env.
  assert.equal(step.status, 'FAIL');
  assert.match(step.details, /\.env\.example/);
  assert.equal(JSON.parse(fmcCheck(root, ['--no-audit', '--no-production', '--json']).stdout).results.find((r) => r.name === 'check-production'), undefined);
});

// --- release-facts.mjs -------------------------------------------------------------

test('release-facts lists what changed since the last release and flags the risky parts', () => {
  const progetto = (state) => `# P\n\n## Servizi\n| Servizio | Immagine e versione | Stato in produzione |\n|---|---|---|\n| photon | komoot/photon:0.6 | ${state} |\n\n## Scelte\n`;
  const root = makeProject({
    'django/apps/crm/migrations/0001_initial.py': 'operations = [migrations.CreateModel(name="Quote")]\n',
    'django/.env.example': '# key\nSECRET_KEY=change-me\nOLD_KEY=x\n',
    'django/requirements.txt': 'Django==6.0.1\ndjangorestframework==3.17.0\n',
    'angular/package.json': JSON.stringify({ dependencies: { '@angular/core': '^21.0.0' } }),
    'PROGETTO.md': progetto('installato komoot/photon:0.6 il 2026-11-01'),
  });
  const git = (...a) => spawnSync('git', ['-c', 'user.email=t@e.x', '-c', 'user.name=t', ...a], { cwd: root, encoding: 'utf8' });
  git('tag', 'release-2026-11-01-1000');
  const write = (name, text) => writeFileSync(path.join(root, name), text);
  write('django/apps/crm/migrations/0002_cleanup.py', [
    'operations = [',
    '    migrations.RemoveField(model_name="quote", name="notes"),',
    '    migrations.RunPython(copy_totals),',
    '    migrations.RunPython(fill, migrations.RunPython.noop),',
    ']',
    '',
  ].join('\n'));
  write('django/.env.example', '# key\nSECRET_KEY=change-me\n# new\nPHOTON_URL=http://photon:2322\n');
  write('django/requirements.txt', 'Django==6.0.2\ndjangorestframework==3.17.0\ngunicorn==23.0.0\n');
  write('angular/package.json', JSON.stringify({ dependencies: { '@angular/core': '^21.0.0', 'primeng': '^21.0.0' } }));
  write('PROGETTO.md', progetto('installato komoot/photon:0.5 il 2026-11-01').replace('komoot/photon:0.6 | installato', 'komoot/photon:0.6 | installato'));
  git('add', '-A');
  git('commit', '-q', '-m', 'Cleanup quotes');

  const res = spawnSync(process.execPath, [path.join(scripts, 'release-facts.mjs'), '--since', 'release-2026-11-01-1000', '--json'], { cwd: root, encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  const report = JSON.parse(res.stdout);
  assert.equal(report.since, 'release-2026-11-01-1000');
  assert.deepEqual(report.commits.map((c) => c.split(' ').slice(1).join(' ')), ['Cleanup quotes']);
  const migration = report.migrations.find((m) => m.file.endsWith('0002_cleanup.py'));
  assert.deepEqual(migration.destructive, ['RemoveField']);
  assert.deepEqual(migration.irreversible, ['RunPython without reverse_code', 'RunPython with noop as reverse']);
  assert.deepEqual(report.env[0].added, ['PHOTON_URL']);
  assert.deepEqual(report.env[0].removed, ['OLD_KEY']);
  const deps = report.dependencies.flatMap((d) => d.changes);
  assert.ok(deps.includes('~ django ==6.0.1 -> ==6.0.2'), deps.join(' | '));
  assert.ok(deps.includes('+ gunicorn ==23.0.0'), deps.join(' | '));
  assert.ok(deps.includes('+ primeng ^21.0.0'), deps.join(' | '));
  assert.match(report.services[0].action, /^update before the release/);
  assert.deepEqual(report.services[0].missingFiles, ['deploy/services/photon/']);
  // gh may be missing where the tests run: the report says so instead of failing.
  assert.equal(typeof report.ci.available, 'boolean');
});

test('release-facts starts from what runs in production and reads shared services by their short name (P05, P12)', () => {
  const progetto = (production) => [
    '# P', '', '## Fatti', '- PostgreSQL in produzione: 17', production, '', '## Servizi',
    '| Servizio | Immagine e versione | A cosa serve | Istanza | Stato in produzione |',
    '|---|---|---|---|---|',
    '| Photon (ricerca di indirizzi su dati OpenStreetMap) | rtuszik/photon-docker:1.3.0 | indirizzi | condivisa (shared-photon) | installato rtuszik/photon-docker:1.3.0 il 2026-12-01 |',
    '| Meilisearch (ricerca) | getmeili/meilisearch:1.12 | ricerca | del sito | da installare |',
    '', '## Scelte', '',
  ].join('\n');
  const root = makeProject({ 'PROGETTO.md': progetto('- In produzione: nessuna immagine'), 'a.txt': '1\n' });
  const git = (...a) => spawnSync('git', ['-c', 'user.email=t@e.x', '-c', 'user.name=t', ...a], { cwd: root, encoding: 'utf8' });
  const production = git('rev-parse', 'HEAD').stdout.trim();
  writeFileSync(path.join(root, 'a.txt'), '2\n');
  git('commit', '-q', '-am', 'Released only to the registry');
  git('tag', 'release-2026-12-12-1801');
  writeFileSync(path.join(root, 'a.txt'), '3\n');
  git('commit', '-q', '-am', 'After the tag');
  const facts = () => JSON.parse(spawnSync(process.execPath, [path.join(scripts, 'release-facts.mjs'), '--json'], { cwd: root, encoding: 'utf8' }).stdout);

  // Without the line it stops (P06): the last tag was only published to the registry, and a report
  // from it would say "Migrations: 0" while production never got them.
  const stopped = spawnSync(process.execPath, [path.join(scripts, 'release-facts.mjs')], { cwd: root, encoding: 'utf8' });
  assert.equal(stopped.status, 2);
  assert.match(stopped.stdout, /no starting point.*In produzione/s);
  assert.match(stopped.stdout, /release-2026-12-12-1801\) is not a starting point/);
  let report;
  // With the line, what runs in production, even if a later tag exists.
  writeFileSync(path.join(root, 'PROGETTO.md'), progetto(`- In produzione: 2026-10-17-1646-${production.slice(0, 7)} (${production.slice(0, 7)}), 2026-10-17`));
  report = facts();
  assert.equal(report.since, production.slice(0, 7));
  assert.match(report.sinceSource, /^production/);
  assert.deepEqual(report.commits.map((c) => c.split(' ').slice(1).join(' ')), ['After the tag', 'Released only to the registry']);

  const [photon, search] = report.services;
  assert.equal(photon.shared, true);
  assert.deepEqual(photon.missingFiles, []);
  assert.match(photon.action, /installed at the declared version/);
  assert.equal(search.shared, false);
  assert.deepEqual(search.missingFiles, ['deploy/services/meilisearch/']);
  assert.equal(search.action, 'install before the release');
});

// --- diff-areas.mjs ----------------------------------------------------------------

test('diff-areas groups the changed files by review area', () => {
  const root = makeProject({ 'django/apps/crm/models.py': 'x = 1\n', 'README.md': 'x\n' });
  const git = (...a) => spawnSync('git', ['-c', 'user.email=t@e.x', '-c', 'user.name=t', ...a], { cwd: root, encoding: 'utf8' });
  git('branch', '-M', 'main');
  git('checkout', '-q', '-b', 'work');
  const write = (name, text) => {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    writeFileSync(path.join(root, name), text);
  };
  write('django/apps/crm/models.py', 'x = 2\n');
  write('django/apps/crm/api/serializers.py', 'y = 1\n');
  write('angular/src/app/features/admin/quotes/quotes.ts', 'export const a = 1;\n');
  write('angular/src/styles.css', 'a {}\n');
  write('django/locale/en/LC_MESSAGES/django.po', 'msgid ""\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'work');
  write('django/.env.example', 'A=1\n'); // uncommitted: counted too
  write('docs/notes.md', 'n\n');

  const res = spawnSync(process.execPath, [path.join(scripts, 'diff-areas.mjs'), 'main', '--json'], { cwd: root, encoding: 'utf8' });
  assert.equal(res.status, 0, res.stdout);
  const report = JSON.parse(res.stdout);
  const area = (name) => report.areas.find((a) => a.name === name).files;
  assert.deepEqual(area('Modelli e migrazioni'), ['django/apps/crm/models.py']);
  // Each file goes to the area of its path; files of no area are listed apart.
  assert.deepEqual(area('API'), ['django/apps/crm/api/serializers.py']);
  assert.deepEqual(area('Componenti Angular'), ['angular/src/app/features/admin/quotes/quotes.ts']);
  assert.deepEqual(area('Stili e grafica'), ['angular/src/styles.css']);
  assert.deepEqual(area('Testi e traduzioni'), ['django/locale/en/LC_MESSAGES/django.po']);
  assert.deepEqual(area('Configurazione e produzione'), ['django/.env.example']);
  assert.deepEqual(report.others, ['docs/notes.md']);
  assert.equal(spawnSync(process.execPath, [path.join(scripts, 'diff-areas.mjs'), 'no-such-branch'], { cwd: root }).status, 2);
  // The range checked comes first: the argument is the base, the branch checked is the current one.
  const head = git('rev-parse', '--short', 'HEAD').stdout.trim();
  const base = git('rev-parse', '--short', 'main').stdout.trim();
  assert.deepEqual(report.range, { base: 'main', baseCommit: base, branch: 'work', head, commits: 1 });
  assert.equal(report.warning, '');
  const text = spawnSync(process.execPath, [path.join(scripts, 'diff-areas.mjs'), 'main'], { cwd: root, encoding: 'utf8' }).stdout;
  assert.equal(text.split('\n')[0], `Range checked: ${base}..${head}, branch work since main (base), 1 commit(s) plus uncommitted changes`);
});

test('diff-areas: a branch given as the one to check instead of its base gives 0 commits and a warning (bartolomeo)', () => {
  const root = makeProject({ 'django/apps/crm/models.py': 'x = 1\n' });
  const git = (...a) => spawnSync('git', ['-c', 'user.email=t@e.x', '-c', 'user.name=t', ...a], { cwd: root, encoding: 'utf8' });
  git('branch', '-M', 'main');
  git('checkout', '-q', '-b', 'std/7-commenti');
  writeFileSync(path.join(root, 'django/apps/crm/models.py'), 'x = 2\n');
  git('commit', '-qam', 'part 7');
  // On std/7, "/fmc:verifica std/7-commenti" compares the branch with itself.
  const res = spawnSync(process.execPath, [path.join(scripts, 'diff-areas.mjs'), 'std/7-commenti'], { cwd: root, encoding: 'utf8' });
  assert.equal(res.status, 0);
  const lines = res.stdout.split('\n');
  assert.match(lines[0], /^Range checked: (\w+)\.\.\1, branch std\/7-commenti since std\/7-commenti \(base\), 0 commit\(s\)/);
  assert.equal(lines[1], 'Warning: std/7-commenti is the base, not the branch to check: the branch checked is always the current one (std/7-commenti), here against itself. Give its base instead, e.g. /fmc:verifica main or the std/ branch before it.');
  // On main, a later branch given as argument: main has no commits after it.
  git('checkout', '-q', 'main');
  const later = spawnSync(process.execPath, [path.join(scripts, 'diff-areas.mjs'), 'std/7-commenti', '--json'], { cwd: root, encoding: 'utf8' });
  assert.match(JSON.parse(later.stdout).warning, /^Warning: std\/7-commenti is the base, not the branch to check, and main has no commits after it\. To check std\/7-commenti, run git switch std\/7-commenti/);
  git('checkout', '-q', 'std/7-commenti');
  // Uncommitted changes only: the range says so.
  assert.match(spawnSync(process.execPath, [path.join(scripts, 'diff-areas.mjs')], { cwd: root, encoding: 'utf8' }).stdout, /^Range checked: uncommitted changes of branch std\/7-commenti \(\w+\)\n/);
});

// --- sync-standards.mjs -------------------------------------------------------------

test('sync-standards reports, then copies the plugin rules and adds the deny rules', () => {
  const root = makeProject({
    '.claude/standards/general.md': 'old text\n',
    '.claude/standards/retired.md': 'gone from the plugin\n',
    '.claude/settings.json': JSON.stringify({ enabledPlugins: { 'fmc@fmc-standards': true }, permissions: { deny: ['Read(**/secrets/**)'] } }),
  });
  const sync = (...a) => spawnSync(process.execPath, [path.join(scripts, 'sync-standards.mjs'), ...a, '--json'], { cwd: root, encoding: 'utf8', env: { ...process.env, CLAUDE_PLUGIN_ROOT: path.dirname(scripts) } });

  const dry = sync();
  assert.equal(dry.status, 1);
  const report = JSON.parse(dry.stdout);
  assert.equal(report.files.find((f) => f.name === 'general.md').status, 'changed');
  assert.equal(report.files.find((f) => f.name === 'check-rules.mjs').status, 'new');
  assert.equal(report.files.find((f) => f.name === 'check-production.mjs').status, 'new');
  assert.deepEqual(report.obsolete, ['retired.md']);
  assert.ok(report.missingDeny.includes('Read(**/.env)'));
  assert.equal(readFileSync(path.join(root, '.claude/standards/general.md'), 'utf8'), 'old text\n'); // nothing written yet

  assert.equal(sync('--apply').status, 0);
  assert.equal(readFileSync(path.join(root, '.claude/standards/general.md'), 'utf8'), readFileSync(path.join(path.dirname(scripts), 'rules', 'general.md'), 'utf8'));
  assert.ok(!existsSync(path.join(root, '.claude/standards/retired.md')));
  const settings = JSON.parse(readFileSync(path.join(root, '.claude/settings.json'), 'utf8'));
  assert.equal(settings.enabledPlugins['fmc@fmc-standards'], true);
  assert.equal(settings.permissions.deny[0], 'Read(**/secrets/**)');
  assert.ok(settings.permissions.deny.includes('Read(!**/.env.example)'));

  assert.equal(sync().status, 0); // up to date now
});

test('sync-standards replaces the stale version number in CLAUDE.md', () => {
  const root = makeProject({ 'CLAUDE.md': '# Site\nRegole in `.claude/standards/` (copia di fmc-standards 0.7.3): non si modificano a mano.\nAltro testo.\n' });
  const sync = (...a) => spawnSync(process.execPath, [path.join(scripts, 'sync-standards.mjs'), ...a, '--json'], { cwd: root, encoding: 'utf8', env: { ...process.env, CLAUDE_PLUGIN_ROOT: path.dirname(scripts) } });
  assert.equal(JSON.parse(sync().stdout).staleClaude, true);
  assert.equal(sync('--apply').status, 0);
  const text = readFileSync(path.join(root, 'CLAUDE.md'), 'utf8');
  assert.doesNotMatch(text, /0\.7\.3/);
  assert.match(text, /copia di fmc-standards, versione in `\.claude\/standards\/VERSION`/);
  assert.match(text, /Altro testo\./);
  assert.equal(JSON.parse(sync().stdout).staleClaude, false);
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

test('shell-guard lets only verified content reach main (Q24)', () => {
  const root = makeProject({ 'HANDOFF.md': '# Handoff\n' });
  const git = (...args) => spawnSync('git', ['-c', 'user.email=t@e.x', '-c', 'user.name=t', ...args], { cwd: root, encoding: 'utf8' });
  const commitFile = (name, text) => {
    writeFileSync(path.join(root, name), text);
    git('add', name);
    git('commit', '-q', '-m', name);
    return git('rev-parse', 'HEAD').stdout.trim();
  };
  const verified = (sha, result = 'PULITO') => writeFileSync(path.join(root, 'HANDOFF.md'), `# Handoff\n\n- Ultima verifica: main ${sha} 2026-12-02 ${result}\n`);
  git('branch', '-M', 'main');
  git('checkout', '-q', '-b', 'work');
  const sha = commitFile('feature.txt', 'one\n');

  // On the work branch: push to main and gh pr merge need the verification of this content.
  assert.equal(shell(root, 'git push origin work:main').status, 2);
  verified(sha);
  assert.equal(decision(shell(root, 'git push origin work:main')), 'ask');
  assert.equal(decision(shell(root, 'gh pr merge 12 --merge')), 'ask');
  verified(sha, 'DA CORREGGERE');
  assert.equal(shell(root, 'git push origin work:main').status, 2);
  verified(sha, 'SOLO AVVISI');
  assert.equal(decision(shell(root, 'git push origin work:main')), 'ask');
  // A change after the verification blocks again; HANDOFF.md alone does not count.
  commitFile('HANDOFF.md', readFileSync(path.join(root, 'HANDOFF.md'), 'utf8') + '- note\n');
  assert.equal(decision(shell(root, 'git push origin work:main')), 'ask');
  commitFile('feature.txt', 'two\n');
  assert.equal(shell(root, 'git push origin work:main').status, 2);
  assert.equal(shell(root, 'gh pr merge 12').status, 2);

  // On main: merging the branch follows the same rule.
  const last = git('rev-parse', 'HEAD').stdout.trim();
  git('checkout', '-q', 'main');
  assert.equal(shell(root, 'git merge work').status, 2);
  verified(last);
  assert.equal(decision(shell(root, 'git merge --no-ff work')), 'ask');
  assert.equal(shell(root, 'git merge --abort').status, 0);

  // A project not under the rules only gets the usual confirmation.
  const plain = makeProject({}, { standardized: false });
  spawnSync('git', ['branch', '-M', 'main'], { cwd: plain });
  assert.equal(decision(shell(plain, 'git push origin main')), 'ask');
});

test('shell-guard keeps main closed while the standardization is in progress (Q26)', () => {
  const root = makeProject({ 'HANDOFF.md': '# Handoff\n', 'docs/standardizzazione.md': '# Standardizzazione\n\nStato: in corso\n' });
  const git = (...args) => spawnSync('git', ['-c', 'user.email=t@e.x', '-c', 'user.name=t', ...args], { cwd: root, encoding: 'utf8' });
  git('add', '-A');
  git('commit', '-q', '-m', 'plan');
  git('branch', '-M', 'main');
  for (const branch of ['std/2-django', 'hotfix/log-hash']) {
    git('checkout', '-q', '-B', branch, 'main');
    writeFileSync(path.join(root, `${branch.replace('/', '-')}.txt`), 'x\n');
    git('add', `${branch.replace('/', '-')}.txt`);
    git('commit', '-q', '-m', branch);
  }
  // Verified, but a standardization branch: blocked, whatever the way to main.
  git('checkout', '-q', 'std/2-django');
  const stdSha = git('rev-parse', 'HEAD').stdout.trim();
  writeFileSync(path.join(root, 'HANDOFF.md'), `# Handoff\n\n- Ultima verifica: main ${stdSha} 2026-12-02 PULITO\n`);
  assert.equal(shell(root, 'git push origin std/2-django:main').status, 2);
  const merged = shell(root, 'gh pr merge 3');
  assert.equal(merged.status, 2, merged.stdout + merged.stderr);
  assert.match(merged.stderr, /standardization is still in progress/);
  // A verified hotfix goes through.
  git('checkout', '-q', 'hotfix/log-hash');
  const hotSha = git('rev-parse', 'HEAD').stdout.trim();
  writeFileSync(path.join(root, 'HANDOFF.md'), `# Handoff\n\n- Ultima verifica: main ${hotSha} 2026-12-02 PULITO\n`);
  assert.equal(decision(shell(root, 'git push origin hotfix/log-hash:main')), 'ask');
  // Once the plan says "completata", the last branch can be released.
  writeFileSync(path.join(root, 'docs/standardizzazione.md'), '# Standardizzazione\n\nStato: completata\n');
  git('checkout', '-q', 'std/2-django');
  writeFileSync(path.join(root, 'HANDOFF.md'), `# Handoff\n\n- Ultima verifica: main ${stdSha} 2026-12-02 PULITO\n`);
  assert.equal(decision(shell(root, 'git push origin std/2-django:main')), 'ask');
});

test('shell-guard applies Q24 and Q26 to the project main only, not to a package next to it', () => {
  const root = makeProject({ 'HANDOFF.md': '# Handoff\n', 'docs/standardizzazione.md': '# Standardizzazione\n\nStato: in corso\n' });
  const pkg = mkdtempSync(path.join(tmpdir(), 'fmc-pkg-'));
  const gitIn = (cwd, ...args) => spawnSync('git', ['-c', 'user.email=t@e.x', '-c', 'user.name=t', ...args], { cwd, encoding: 'utf8' });
  gitIn(pkg, 'init', '-q', '-b', 'main');
  writeFileSync(path.join(pkg, 'README.md'), 'pkg\n');
  gitIn(pkg, 'add', 'README.md');
  gitIn(pkg, 'commit', '-q', '-m', 'first');
  // The package's main: not blocked by this project's plan, but still a push to main to confirm.
  assert.equal(decision(shell(root, `git -C ${pkg} push -u origin main`)), 'ask');
  // cd in front of a command is blocked in a standardized project (H13), so the same push with cd stops.
  assert.equal(shell(root, `cd ${pkg} && git push -u origin main`).status, 2);
  // The project's own main stays closed.
  assert.equal(shell(root, 'git push origin HEAD:main').status, 2);
  assert.equal(shell(root, `cd ${pkg} && cd ${root} && git push origin HEAD:main`).status, 2);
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

test('shell-guard blocks recursive searches that would read the real .env (G06)', () => {
  const root = makeProject({ 'django/.env': 'SECRET_KEY=real\n', 'django/apps/crm/models.py': 'x = 1\n', '.env.example': 'X=\n' });
  // The command that read .env lines in fmcinfo: .env appears only inside a grep -v filter.
  const fmcinfo = `cd ${root} && grep -rn "OBSOLETE_FILES" --exclude-dir=node_modules . | grep -v "^./.env.example" | head`;
  assert.equal(shell(root, fmcinfo).status, 2);
  assert.equal(shell(root, 'grep -Rin token django').status, 2);
  assert.equal(shell(root, 'grep --recursive token .').status, 2);
  assert.equal(shell(root, 'rg --hidden token .').status, 2);
  assert.equal(shell(root, 'rg -uu token').status, 2);
  assert.equal(shell(root, 'find . -type f -exec grep -l token {} +').status, 2);
  assert.equal(shell(root, 'find django -name "*.py" | xargs grep token').status, 2);
  // Allowed: .env left out, a folder without .env, plain rg (skips hidden and ignored files), git grep.
  assert.equal(shell(root, "grep -rn token --exclude='.env*' .").status, 0);
  assert.equal(shell(root, 'grep -rn token django/apps').status, 0);
  assert.equal(shell(root, 'rg token .').status, 0);
  assert.equal(shell(root, "rg --hidden -g '!.env*' token .").status, 0);
  assert.equal(shell(root, 'git grep -n token').status, 0);
  assert.equal(shell(root, "find . -type f ! -name '.env*' -exec grep -l token {} +").status, 0);
  assert.equal(shell(root, 'grep -n token django/apps/crm/models.py').status, 0);
});

test('shell-guard: code files of a standardized project are written with Write or Edit, not from the shell', () => {
  const root = makeProject({ 'django/apps/crm/models.py': 'x = 1\n' });
  for (const command of [
    "cat > django/apps/crm/models.py <<'EOF'\nx = 2\nEOF",
    'echo "y = 3" >> django/apps/crm/models.py',
    'printf x | tee angular/src/app/app.ts',
    'sed -i "s/x/y/" django/apps/crm/models.py',
    `python3 -c "open('django/apps/crm/models.py', 'w').write('x')"`,
    "python3 - <<'EOF'\nfrom pathlib import Path\nPath('django/apps/crm/tests/test_x.py').write_text('x')\nEOF",
    'cd django && echo x > apps/crm/models.py',
    'echo x > docs/notes.md',
    "sed -i 's/a/b/' docs/notes.md",
    "sed -i -e 's/a/b/' HANDOFF.md",
    "perl -pi -e 's/a/b/' README.md",
    "awk -i inplace '{print}' PROGETTO.md",
    "python3 -c \"open('docs/notes.md', 'w').write('x')\"",
  ]) {
    assert.equal(shell(root, command).status, 2, command);
  }
  for (const command of [
    'echo x > /tmp/scratch.py',
    'python manage.py test > /tmp/out.txt',
    'cat django/apps/crm/models.py',
    'npm run build > build.log',
    "sed -i 's/a/b/' /tmp/scratch.md",
    "sed -n 's/a/b/p' docs/notes.md",
  ]) {
    assert.equal(shell(root, command).status, 0, command);
  }
  // Not standardized (no .claude/standards/): left alone.
  const plain = makeProject({ 'django/apps/crm/models.py': 'x = 1\n' }, { standardized: false });
  assert.equal(shell(plain, 'echo x > django/apps/crm/models.py').status, 0);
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
    // (sed on a scratch file: files of the project can no longer be edited from the shell, H10, H13)
    'cat .claude/standards/django.md && sed -i "s/a/b/" /tmp/notes.md',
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
  // Not a secret: allowed where variables in front of a command are (a project not standardized, H13).
  const plain = makeProject({}, { standardized: false });
  assert.equal(shell(plain, 'SECRET_KEY=ci-not-a-real-secret python manage.py test').status, 0);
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

test('stop-tests uses the check-rules copy of the project, so a new check waits for /fmc:aggiorna-standard', () => {
  // The project's copy knows nothing of D07 errors: the date.today() written now does not block yet.
  const copy = "process.stdout.write('check-rules: 1 files checked, 0 errors\\n');\n";
  const root = makeProject({ '.claude/standards/check-rules.mjs': copy, 'docs/a.md': 'x\n' });
  write(root, 'django/apps/crm/services.py', 'def f():\n    return date.today()\n');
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

test('shell-guard blocks cd and variables in front of a command in a standardized project (H13, G15)', () => {
  const root = makeProject();
  for (const command of [
    'cd django && python manage.py test',
    'cd angular; npm test',
    'pushd django && ruff check .',
    'DB_ENGINE= DJANGO_SETTINGS_MODULE=config.settings.dev python manage.py test',
    'PATH=/opt/bin:$PATH node scripts/x.mjs',
    'env DEBUG=1 python manage.py check',
    "$env:DB_ENGINE=''; python manage.py test",
    'git status && DB_ENGINE= python manage.py test',
  ]) {
    assert.equal(shell(root, command).status, 2, command);
  }
  for (const command of [
    'cd django',
    'python django/manage.py test --settings=config.settings.test',
    'git -C django status',
    'npm --prefix angular test',
    'git commit -m "Fix: DB_ENGINE= is not needed any more"',
    "git commit -F - <<'EOF'\nTitle\n\nDB_ENGINE= python manage.py test is gone\nEOF",
    'grep -n "A=1 b" django/config/settings/base.py',
  ]) {
    assert.equal(shell(root, command).status, 0, command);
  }
  // A project not yet standardized keeps working as before.
  const plain = makeProject({}, { standardized: false });
  assert.equal(shell(plain, 'cd django && python manage.py test').status, 0);
});

test('shell-guard blocks checks piped into a filter, which hides their exit code (G15)', () => {
  const root = makeProject();
  for (const command of [
    'node /p/scripts/fmc-check.mjs --no-audit | tail -5',
    'python /p/django/manage.py test /p/django --settings=config.settings.test 2>&1 | grep FAIL',
    'npm --prefix /p/angular test | head',
    'node /p/.claude/standards/check-rules.mjs --all | grep ERROR',
  ]) {
    const res = shell(root, command);
    assert.equal(res.status, 2, command);
    assert.match(res.stderr, /exit code/);
  }
  for (const command of [
    'node /p/scripts/fmc-check.mjs --no-audit',
    'node /p/scripts/fmc-check.mjs || echo failed',
    'git log --oneline | head -3',
    'git commit -m "fmc-check.mjs | tail no longer used"',
  ]) {
    assert.equal(shell(root, command).status, 0, command);
  }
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

test('check-rules: no G01 in migrations, still in tests; one line per finding even for a file named twice (B-6, B-7)', () => {
  const root = makeProject({
    'django/apps/storico/migrations/0003_storico_cliente.py': 'operations = [("cliente_storico", 1)]\n',
    'django/apps/storico/tests/test_views.py': 'def test_salva_cliente():\n    pass\n',
  });
  const { report } = checkRules(root, ['--all']);
  assert.deepEqual(report.findings.filter((f) => f.rule === 'G01').map((f) => f.file), ['django/apps/storico/tests/test_views.py']);
  // The same file twice on the command line (or ./ and a full path): every finding once.
  // Two any on one line (the case seen in bartolomeo): one line, not two identical ones.
  write(root, 'angular/src/app/x.ts', 'export function listaClienti(a: any, b: any) {\n  return [a, b];\n}\n');
  const file = 'angular/src/app/x.ts';
  const twice = checkRules(root, [file, `./${file}`, path.join(root, file)]).report;
  const lines = twice.findings.map((f) => `${f.file}:${f.line}:${f.rule}`);
  assert.equal(lines.length, new Set(lines).size, lines.join('\n'));
  assert.ok(lines.includes('angular/src/app/x.ts:1:G01') && lines.includes('angular/src/app/x.ts:1:A11'));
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
    'error:D07:services.py:2',
    'error:D07:services.py:3',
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

test('session-start asks for the cleanup when the documents read in every task grow too long (Q07)', () => {
  const root = makeProject({
    'django/manage.py': '',
    'HANDOFF.md': 'x'.repeat(5000),
    'PROGETTO.md': 'y'.repeat(1000),
    'docs/standardizzazione.md': 'z'.repeat(25000),
    'docs/HISTORY.md': 'h'.repeat(90000), // the archive is never loaded: no limit
  });
  const result = runHook('session-start.mjs', {}, root);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /HANDOFF\.md 5 KB \(limit 4 KB\)/);
  assert.match(result.stdout, /docs\/standardizzazione\.md 25 KB \(limit 20 KB\)/);
  assert.doesNotMatch(result.stdout, /PROGETTO\.md \d|HISTORY\.md \d/);

  const small = makeProject({ 'django/manage.py': '', 'HANDOFF.md': 'short\n' });
  assert.doesNotMatch(runHook('session-start.mjs', {}, small).stdout, /too long/);
});

test('session-start warns when the project rules are older than the plugin', () => {
  const root = makeProject({ 'django/manage.py': '' });
  const result = runHook('session-start.mjs', {}, root);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /fmc:aggiorna-standard/);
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

test('fmc-check --postgres repeats the Django tests on a throwaway PostgreSQL and stops it (X23)', { skip: isWindows && 'the fake docker is a shell script' }, () => {
  const root = fakeChecksProject();
  write(root, 'PROGETTO.md', '## Fatti\n- PostgreSQL in produzione: 16\n');
  // A fake docker: logs every call; "run" prints an id, "port" a local port, exec and stop succeed.
  const bin = mkdtempSync(path.join(tmpdir(), 'fmc-docker-'));
  const log = path.join(bin, 'calls.log');
  write(bin, 'docker', `#!/bin/sh\necho "$*" >> "${log}"\ncase "$1" in\n  run) echo abc123 ;;\n  port) echo 127.0.0.1:55432 ;;\nesac\nexit 0\n`);
  spawnSync('chmod', ['+x', path.join(bin, 'docker')]);
  const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` };
  const run = (args) => spawnSync(process.execPath, [path.join(scripts, 'fmc-check.mjs'), ...args], { cwd: root, encoding: 'utf8', env });

  // Without the test settings of D55 the step is skipped, and no container starts.
  let report = JSON.parse(run(['--only', 'backend', '--postgres', '--no-audit', '--json']).stdout);
  assert.match(report.results.find((r) => r.name === 'Django tests (PostgreSQL)').summary, /config\/settings\/test\.py/);
  assert.equal(existsSync(log), false);

  write(root, 'django/config/settings/test.py', '# test settings\n');
  // The fake manage.py fails when DB_ENGINE=postgres: the second run must see it.
  const res = run(['--only', 'backend', '--postgres', '--no-audit', '--json']);
  report = JSON.parse(res.stdout);
  const step = report.results.find((r) => r.name === 'Django tests (PostgreSQL)');
  assert.equal(step.status, 'FAIL', JSON.stringify(step));
  assert.equal(res.status, 1);
  assert.equal(report.results.find((r) => r.name === 'Django tests').status, 'PASS');
  const calls = readFileSync(log, 'utf8');
  assert.match(calls, /^run -d --rm .* -p 127\.0\.0\.1::5432 postgres:16$/m);
  assert.match(calls, /^stop abc123$/m);
});

test('the temporary PostgreSQL has the version of PROGETTO.md, 19 when it is not written, also in the rehearsal (D57, D64)', async () => {
  const { postgresVersion } = await import(pathToFileURL(path.join(scripts, 'postgres-temp.mjs')).href);
  const plan = (root) => {
    const res = spawnSync(process.execPath, [path.join(scripts, 'rehearsal.mjs'), '--plan', '--site', 'demo', '--old', 'a', '--new', 'b'], { cwd: root, encoding: 'utf8' });
    assert.equal(res.status, 0, res.stdout + res.stderr);
    return JSON.parse(res.stdout).postgres;
  };
  const missing = makeProject({ 'PROGETTO.md': '## Fatti\n' });
  assert.equal(postgresVersion(missing), '19');
  assert.equal(plan(missing), 'postgres:19');
  const written = makeProject({ 'PROGETTO.md': '## Fatti\n- PostgreSQL in produzione: 17\n' });
  assert.equal(postgresVersion(written), '17');
  assert.equal(plan(written), 'postgres:17');
  // The model of a new project declares the same version.
  assert.match(readFileSync(path.resolve(import.meta.dirname, '..', 'templates', 'PROGETTO.md'), 'utf8'), /^- PostgreSQL in produzione: 19$/m);
});

// --- templates/services/photon/install.sh (P12) ------------------------------------------------

/** Runs install.sh with a fake docker that logs every call with the FORCE_UPDATE it receives. */
function runPhotonInstall(args, { answers = true } = {}) {
  const home = mkdtempSync(path.join(tmpdir(), 'fmc-photon-'));
  const bin = path.join(home, 'bin');
  const log = path.join(home, 'docker.log');
  write(bin, 'docker', [
    '#!/bin/bash',
    `echo "$* FORCE=\${PHOTON_FORCE_UPDATE:-unset}" >> "${log}"`,
    `[ "$1" = run ] && exit ${answers ? 0 : 1}`,
    '[ "$1" = inspect ] && echo rtuszik/photon-docker:2.5.0',
    'exit 0',
    '',
  ].join('\n'));
  spawnSync('chmod', ['+x', path.join(bin, 'docker')]);
  const script = path.resolve(import.meta.dirname, '..', 'templates', 'services', 'photon', 'install.sh');
  const res = spawnSync('bash', [script, ...args], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, PHOTON_WAIT_MINUTES: answers ? '1' : '0', PHOTON_POLL_SECONDS: '0' },
  });
  const ups = readFileSync(log, 'utf8').split('\n').filter((l) => / up -d/.test(l)).map((l) => l.replace(/^.* up -d/, 'up -d'));
  return { res, ups };
}

test('photon install.sh --reindex builds once, then recreates the container with FORCE_UPDATE=FALSE (P12)', { skip: isWindows && 'server script: bash on Linux' }, () => {
  const reindex = runPhotonInstall(['--reindex']);
  assert.equal(reindex.res.status, 0, reindex.res.stderr);
  assert.deepEqual(reindex.ups, ['up -d --force-recreate FORCE=TRUE', 'up -d --force-recreate FORCE=FALSE']);
  const plain = runPhotonInstall([]);
  assert.equal(plain.res.status, 0, plain.res.stderr);
  assert.deepEqual(plain.ups, ['up -d FORCE=unset']);
  // Photon never answers: the container keeps FORCE_UPDATE=TRUE and the message says what to do.
  const stuck = runPhotonInstall(['--reindex'], { answers: false });
  assert.equal(stuck.res.status, 1);
  assert.deepEqual(stuck.ups, ['up -d --force-recreate FORCE=TRUE']);
  assert.match(stuck.res.stderr, /run install\.sh again \(without --reindex\)/);
});

// --- templates/server/update-site.sh (P05, P09-P11) --------------------------------------------

/** A fake server: sites folder, fake docker and curl on the PATH, every docker call logged. */
function fakeServer({ nginxFails = false, healthCode = '200' } = {}) {
  const home = mkdtempSync(path.join(tmpdir(), 'fmc-server-'));
  const sites = path.join(home, 'sites');
  const site = path.join(sites, 'demo');
  write(site, 'compose.yml', 'services: {}\n');
  write(site, '.env', 'SECRET_KEY=x\n');
  spawnSync('chmod', ['600', path.join(site, '.env')]);
  write(site, 'site.env', 'DOMAIN=demo.example\nDB_NAME=demo\nDB_USER=demo\n');
  write(site, 'www/frontend/index.html', 'old\n');
  write(sites, 'shared-nginx/conf.d/demo.conf', 'old conf\n');
  const bin = path.join(home, 'bin');
  const log = path.join(home, 'docker.log');
  // Local images: one "repo:tag" per line; untagged ones as "<id> <repo>@<digest>".
  const images = path.join(home, 'images.txt');
  const dangling = path.join(home, 'dangling.txt');
  writeFileSync(images, '');
  writeFileSync(dangling, '');
  write(bin, 'docker', [
    '#!/bin/bash',
    `echo "$*" >> "${log}"`,
    `IMAGES="${images}"; DANGLING="${dangling}"`,
    'last="${@: -1}"',
    'case "$1 $2" in',
    `  "exec shared-nginx") [ "$3" = nginx ] && [ "$4" = -t ] && exit ${nginxFails ? 1 : 0}; exit 0 ;;`,
    '  "exec shared-postgres") echo DUMP; exit 0 ;;',
    '  "image inspect")',
    '    case "$*" in *RepoDigests*) awk -v id="$last" \'$1 == id { $1 = ""; sub(/^ /, ""); print }\' "$DANGLING"; exit 0 ;; esac',
    '    grep -qxF "$last" "$IMAGES" || exit 1',
    '    echo abcdef1234567890; exit 0 ;;',
    '  "image ls")',
    '    case "$*" in *dangling=true*) cut -d" " -f1 "$DANGLING"; exit 0 ;; esac',
    '    grep "^$last:" "$IMAGES"; exit 0 ;;',
    '  "image rm")',
    '    [ -n "$FAIL_RM" ] && [ "$3" = "$FAIL_RM" ] && exit 1',
    '    grep -vxF "$3" "$IMAGES" > "$IMAGES.tmp"; mv "$IMAGES.tmp" "$IMAGES"',
    '    awk -v id="$3" \'$1 != id\' "$DANGLING" > "$DANGLING.tmp"; mv "$DANGLING.tmp" "$DANGLING"',
    '    exit 0 ;;',
    'esac',
    'case "$1" in',
    '  pull) [ -n "$FAIL_PULL" ] && exit 1; grep -qxF "$last" "$IMAGES" || echo "$last" >> "$IMAGES"; exit 0 ;;',
    `  info) echo "${home}"; exit 0 ;;`,
    '  inspect) echo true ;;',
    '  run) for a in "$@"; do case "$a" in *:/output) echo new > "${a%:/output}/index.html" ;; esac; done ;;',
    'esac',
    'exit 0',
    '',
  ].join('\n'));
  write(bin, 'curl', `#!/bin/bash\necho "${healthCode}"\n`);
  spawnSync('chmod', ['+x', path.join(bin, 'docker'), path.join(bin, 'curl')]);
  const script = path.resolve(import.meta.dirname, '..', 'templates', 'server', 'update-site.sh');
  const run = (args, extraEnv = {}) =>
    spawnSync('bash', [script, ...args], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, SITES_DIR: sites, HEALTH_TIMEOUT: '3', ...extraEnv } });
  const calls = () => (existsSync(log) ? readFileSync(log, 'utf8') : '');
  const localImages = () => readFileSync(images, 'utf8').split('\n').filter(Boolean).sort();
  return { home, sites, site, run, calls, images, dangling, localImages };
}

test('update-site.sh refuses latest and tags without the hash, and touches nothing when an image is missing (P05)', { skip: isWindows && 'server script: bash on Linux' }, () => {
  const server = fakeServer();
  for (const tag of ['latest', '2026-12-12-1801']) {
    const res = server.run(['demo', tag]);
    assert.equal(res.status, 1, tag);
    assert.match(res.stderr, /P05/);
  }
  const res = server.run(['demo', '2026-12-12-1801-01f270f'], { FAIL_PULL: '1' });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /cannot pull .*nothing touched/);
  assert.equal(readFileSync(path.join(server.site, 'www', 'frontend', 'index.html'), 'utf8'), 'old\n');
  assert.doesNotMatch(server.calls(), /compose|pg_dump/);
});

test('update-site.sh updates in order, keeps the copies, and rolls back (P09, P10, P11)', { skip: isWindows && 'server script: bash on Linux' }, () => {
  const server = fakeServer();
  write(server.site, 'image.env', 'SITE=demo\nREGISTRY=ghcr.io/fmc-info\nIMAGE_TAG=2026-10-17-1646-77a8e5b\n');
  write(server.home, 'NGINX.CONF', 'new conf\n');
  const res = server.run(['demo', '2026-12-12-1801-01f270f', '--nginx', path.join(server.home, 'NGINX.CONF')]);
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /In produzione: 2026-12-12-1801-01f270f \(abcdef1\)/);
  // Order: pull, frontend into a new folder, nginx -t, stop, backup, new backend, reload.
  const calls = server.calls().split('\n');
  const at = (re) => calls.findIndex((c) => re.test(c));
  const order = [/^pull .*demo-backend/, /^run --rm -v .*frontend\.new:\/output/, /^exec shared-nginx nginx -t/, /compose .* stop backend/, /pg_dump/, /compose .* up -d backend/, /nginx -s reload/];
  const positions = order.map(at);
  assert.ok(positions.every((p, i) => p >= 0 && (i === 0 || p > positions[i - 1])), positions.join(','));
  assert.equal(readFileSync(path.join(server.site, 'image.env'), 'utf8'), 'SITE=demo\nREGISTRY=ghcr.io/fmc-info\nIMAGE_TAG=2026-12-12-1801-01f270f\nFRONTEND_TAG=2026-12-12-1801-01f270f\n');
  assert.equal(readFileSync(path.join(server.site, 'www', 'frontend', 'index.html'), 'utf8'), 'new\n');
  assert.equal(readFileSync(path.join(server.site, 'www', 'frontend.prev', 'index.html'), 'utf8'), 'old\n');
  assert.equal(readFileSync(path.join(server.site, 'prev', 'nginx', 'demo.conf'), 'utf8'), 'old conf\n');
  assert.equal(readFileSync(path.join(server.sites, 'shared-nginx', 'conf.d', 'demo.conf'), 'utf8'), 'new conf\n');

  // A second update, then the rollback puts back what ran before it.
  assert.equal(server.run(['demo', '2026-12-13-0900-1234567']).status, 0);
  const back = server.run(['demo', '--rollback']);
  assert.equal(back.status, 0, back.stdout + back.stderr);
  assert.match(back.stdout, /In produzione: 2026-12-12-1801-01f270f/);
  assert.match(readFileSync(path.join(server.site, 'image.env'), 'utf8'), /IMAGE_TAG=2026-12-12-1801-01f270f/);
  assert.match(readFileSync(path.join(server.site, 'releases.log'), 'utf8'), /rollback to 2026-12-12-1801-01f270f ok/);
});

test('update-site.sh --only frontend swaps only the frontend files, --only backend leaves them, and the rollback undoes each (P18)', { skip: isWindows && 'server script: bash on Linux' }, () => {
  const server = fakeServer();
  // An image.env written before P18: IMAGE_TAG holds for both images.
  write(server.site, 'image.env', 'SITE=demo\nREGISTRY=ghcr.io/fmc-info\nIMAGE_TAG=2026-12-12-1801-01f270f\n');
  // The images that run are on the server.
  writeFileSync(server.images, 'ghcr.io/fmc-info/demo-backend:2026-12-12-1801-01f270f\nghcr.io/fmc-info/demo-frontend:2026-12-12-1801-01f270f\n');
  const tags = () => readFileSync(path.join(server.site, 'image.env'), 'utf8');
  const res = server.run(['demo', '2026-12-17-0900-aaaaaaa', '--only', 'frontend']);
  assert.equal(res.status, 0, res.stdout + res.stderr);
  const calls = server.calls();
  assert.match(calls, /pull -q ghcr.io\/fmc-info\/demo-frontend:2026-12-17-0900-aaaaaaa/);
  assert.doesNotMatch(calls, /demo-backend:2026-12-17|stop backend|up -d backend|pg_dump/);
  assert.match(tags(), /IMAGE_TAG=2026-12-12-1801-01f270f\nFRONTEND_TAG=2026-12-17-0900-aaaaaaa/);
  assert.equal(readFileSync(path.join(server.site, 'www', 'frontend', 'index.html'), 'utf8'), 'new\n');
  assert.match(res.stdout, /In produzione: 2026-12-12-1801-01f270f \(abcdef1\), \S+; frontend 2026-12-17-0900-aaaaaaa \(abcdef1\)/);
  assert.match(readFileSync(path.join(server.site, 'releases.log'), 'utf8'), /update to 2026-12-17-0900-aaaaaaa \(only frontend\) ok/);

  // Rollback: the old frontend files and tags come back.
  const back = server.run(['demo', '--rollback']);
  assert.equal(back.status, 0, back.stdout + back.stderr);
  assert.equal(readFileSync(path.join(server.site, 'www', 'frontend', 'index.html'), 'utf8'), 'old\n');
  assert.match(back.stdout, /In produzione: 2026-12-12-1801-01f270f \(abcdef1\), [0-9-]+$/m);

  // --only backend: backup and new backend, frontend files and their tag untouched, no stale
  // frontend.prev left for a rollback to swap in.
  write(server.site, 'www/frontend.prev/index.html', 'older\n');
  const be = server.run(['demo', '2026-12-17-1000-bbbbbbb', '--only', 'backend']);
  assert.equal(be.status, 0, be.stdout + be.stderr);
  assert.doesNotMatch(server.calls(), /demo-frontend:2026-12-17-1000/);
  assert.match(server.calls(), /pg_dump/);
  assert.match(tags(), /IMAGE_TAG=2026-12-17-1000-bbbbbbb\nFRONTEND_TAG=2026-12-12-1801-01f270f/);
  assert.equal(existsSync(path.join(server.site, 'www', 'frontend.prev')), false);
  assert.equal(server.run(['demo', '--rollback']).status, 0);
  assert.equal(readFileSync(path.join(server.site, 'www', 'frontend', 'index.html'), 'utf8'), 'old\n');
  assert.match(tags(), /IMAGE_TAG=2026-12-12-1801-01f270f/);
});

test('update-site.sh removes the old images of the site after a successful update, never others (P21)', { skip: isWindows && 'server script: bash on Linux' }, () => {
  const server = fakeServer();
  const [old, a, b] = ['2026-11-01-0900-0000001', '2026-12-01-0900-aaaaaaa', '2026-12-02-0900-bbbbbbb'];
  const reg = 'ghcr.io/fmc-info';
  write(server.site, 'image.env', `SITE=demo\nREGISTRY=${reg}\nIMAGE_TAG=${a}\nFRONTEND_TAG=${a}\n`);
  writeFileSync(server.images, [`${reg}/demo-backend:${old}`, `${reg}/demo-frontend:${old}`, `${reg}/demo-backend:${a}`, `${reg}/demo-frontend:${a}`, `${reg}/other-backend:${old}`, 'ghcr.io/komoot/photon:0.7', `${reg}/demo-backendx:${old}`, ''].join('\n'));
  // Untagged: one of this site, one of another site, one shared by this site and another (stays).
  writeFileSync(server.dangling, `sha256:d1 ${reg}/demo-backend@sha256:aa\nsha256:d2 ${reg}/other-frontend@sha256:bb\nsha256:d3 ${reg}/demo-frontend@sha256:cc ${reg}/other-frontend@sha256:cc\n`);
  const res = server.run(['demo', b]);
  assert.equal(res.status, 0, res.stdout + res.stderr);
  // Kept: what runs (b) and the rollback (a); other sites, shared services and a look-alike name untouched.
  assert.deepEqual(server.localImages(), [`${reg}/demo-backend:${a}`, `${reg}/demo-backend:${b}`, `${reg}/demo-backendx:${old}`, `${reg}/demo-frontend:${a}`, `${reg}/demo-frontend:${b}`, `${reg}/other-backend:${old}`, 'ghcr.io/komoot/photon:0.7']);
  assert.equal(readFileSync(server.dangling, 'utf8'), `sha256:d2 ${reg}/other-frontend@sha256:bb\nsha256:d3 ${reg}/demo-frontend@sha256:cc ${reg}/other-frontend@sha256:cc\n`);
  assert.match(res.stdout, new RegExp(`cleanup: removed 3 image\\(s\\) of demo \\(${reg}/demo-backend:${old} ${reg}/demo-frontend:${old} sha256:d1 \\(untagged\\)\\), freed (\\d+ MB|unknown)`));
  assert.match(readFileSync(path.join(server.site, 'releases.log'), 'utf8'), /update to 2026-12-02-0900-bbbbbbb ok.*\n.*cleanup: removed 3 image/);
  // The line for Claude stays the last one.
  assert.match(res.stdout.trim().split('\n').at(-1), /update done\. Tell Claude: In produzione: 2026-12-02-0900-bbbbbbb/);
  assert.doesNotMatch(server.calls(), /image prune/);
});

test('update-site.sh: a removal that fails is a warning, and nothing is removed after a failed update or in a rollback (P21)', { skip: isWindows && 'server script: bash on Linux' }, () => {
  const reg = 'ghcr.io/fmc-info';
  const [old, a, b] = ['2026-11-01-0900-0000001', '2026-12-01-0900-aaaaaaa', '2026-12-02-0900-bbbbbbb'];
  const seed = (server) => {
    write(server.site, 'image.env', `SITE=demo\nREGISTRY=${reg}\nIMAGE_TAG=${a}\nFRONTEND_TAG=${a}\n`);
    writeFileSync(server.images, `${reg}/demo-backend:${old}\n${reg}/demo-frontend:${old}\n${reg}/demo-backend:${a}\n`);
  };
  const server = fakeServer();
  seed(server);
  const res = server.run(['demo', b], { FAIL_RM: `${reg}/demo-backend:${old}` });
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, new RegExp(`warning: could not remove ${reg}/demo-backend:${old}`));
  assert.match(res.stdout, new RegExp(`cleanup: removed 1 image\\(s\\) of demo .*; not removed: ${reg}/demo-backend:${old}`));

  // A failed update (no health answer): the old images stay for the rollback.
  const failing = fakeServer({ healthCode: '500' });
  seed(failing);
  assert.equal(failing.run(['demo', b]).status, 1);
  assert.doesNotMatch(failing.calls(), /image rm/);
  assert.ok(failing.localImages().includes(`${reg}/demo-backend:${old}`));
  // The rollback removes nothing either.
  write(path.join(failing.home, 'bin'), 'curl', '#!/bin/bash\necho 200\n');
  assert.equal(failing.run(['demo', '--rollback']).status, 0);
  assert.doesNotMatch(failing.calls(), /image rm/);
});

test('update-site.sh --only keeps the tag of the other image; the rollback pulls a previous image that is gone (P21, P11)', { skip: isWindows && 'server script: bash on Linux' }, () => {
  const reg = 'ghcr.io/fmc-info';
  const [a, b, c] = ['2026-12-01-0900-aaaaaaa', '2026-12-02-0900-bbbbbbb', '2026-12-03-0900-ccccccc'];
  const server = fakeServer();
  write(server.site, 'image.env', `SITE=demo\nREGISTRY=${reg}\nIMAGE_TAG=${a}\nFRONTEND_TAG=${a}\n`);
  writeFileSync(server.images, `${reg}/demo-backend:${a}\n${reg}/demo-frontend:${a}\n`);
  // --only backend: the frontend of a stays (it runs), the backend of a stays (rollback).
  assert.equal(server.run(['demo', b, '--only', 'backend']).status, 0);
  assert.deepEqual(server.localImages(), [`${reg}/demo-backend:${a}`, `${reg}/demo-backend:${b}`, `${reg}/demo-frontend:${a}`]);
  // --only frontend: backend b runs, frontend c runs, prev is b + a: backend a goes.
  assert.equal(server.run(['demo', c, '--only', 'frontend']).status, 0);
  assert.deepEqual(server.localImages(), [`${reg}/demo-backend:${b}`, `${reg}/demo-frontend:${a}`, `${reg}/demo-frontend:${c}`]);

  // Rollback with the previous image present: no pull.
  const before = server.calls().length;
  assert.equal(server.run(['demo', '--rollback']).status, 0);
  assert.doesNotMatch(server.calls().slice(before), /^pull/m);

  // Rollback with the previous backend image removed by hand: pulled first.
  const other = fakeServer();
  write(other.site, 'image.env', `SITE=demo\nREGISTRY=${reg}\nIMAGE_TAG=${a}\nFRONTEND_TAG=${a}\n`);
  assert.equal(other.run(['demo', b]).status, 0);
  writeFileSync(other.images, `${reg}/demo-backend:${b}\n${reg}/demo-frontend:${b}\n`);
  const back = other.run(['demo', '--rollback']);
  assert.equal(back.status, 0, back.stdout + back.stderr);
  assert.match(back.stdout, new RegExp(`${reg}/demo-backend:${a} is no longer on the server: pulling it from the registry`));
  assert.ok(other.localImages().includes(`${reg}/demo-backend:${a}`));

  // Not in the registry either: a clear message and nothing touched.
  const gone = fakeServer();
  write(gone.site, 'image.env', `SITE=demo\nREGISTRY=${reg}\nIMAGE_TAG=${a}\nFRONTEND_TAG=${a}\n`);
  assert.equal(gone.run(['demo', b]).status, 0);
  writeFileSync(gone.images, '');
  const failed = gone.run(['demo', '--rollback'], { FAIL_PULL: '1' });
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, new RegExp(`cannot pull ${reg}/demo-backend:${a} for the rollback: the registry does not have it`));
  assert.match(readFileSync(path.join(gone.site, 'image.env'), 'utf8'), new RegExp(`IMAGE_TAG=${b}`));
  assert.equal(readFileSync(path.join(gone.site, 'www', 'frontend', 'index.html'), 'utf8'), 'new\n');
});

test('update-site.sh --only refuses a wrong value, a site with nothing running and the other modes (P18)', { skip: isWindows && 'server script: bash on Linux' }, () => {
  const server = fakeServer();
  for (const args of [['demo', '2026-12-17-0900-aaaaaaa', '--only', 'db'], ['demo', '2026-12-17-0900-aaaaaaa', '--only', 'frontend'], ['demo', '2026-12-17-0900-aaaaaaa', '--only', 'backend', '--test-migrations']]) {
    const res = server.run(args);
    assert.equal(res.status, 1, args.join(' '));
    assert.match(res.stderr, /--only/);
  }
  assert.doesNotMatch(server.calls(), /pull/);
});

test('update-site.sh puts the nginx files back when nginx -t fails, before stopping anything (P09)', { skip: isWindows && 'server script: bash on Linux' }, () => {
  const server = fakeServer({ nginxFails: true });
  write(server.home, 'NGINX.CONF', 'broken conf\n');
  const res = server.run(['demo', '2026-12-12-1801-01f270f', '--nginx', path.join(server.home, 'NGINX.CONF')]);
  assert.equal(res.status, 1);
  assert.match(res.stderr, /nginx -t failed/);
  assert.equal(readFileSync(path.join(server.sites, 'shared-nginx', 'conf.d', 'demo.conf'), 'utf8'), 'old conf\n');
  assert.doesNotMatch(server.calls(), /stop backend|pg_dump/);
});

test('update-site.sh accepts a rollback to an image without /api/health/ when the home page answers (P10)', { skip: isWindows && 'server script: bash on Linux' }, () => {
  const server = fakeServer({ healthCode: '404' });
  write(server.site, 'image.env', 'SITE=demo\nREGISTRY=ghcr.io/fmc-info\nIMAGE_TAG=2026-10-17-1646-77a8e5b\n');
  // The fake curl answers 404 for the health URL and for the home page: no 200 anywhere fails.
  const res = server.run(['demo', '2026-12-12-1801-01f270f']);
  assert.equal(res.status, 1);
  assert.match(res.stderr, /FAILED. Roll back with/);
  write(path.join(server.home, 'bin'), 'curl', '#!/bin/bash\ncase "$*" in *api/health*) echo 404 ;; *) echo 200 ;; esac\n');
  const ok = server.run(['demo', '--rollback']);
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /older than P10/);
});

// --- rehearsal.mjs (X22) ------------------------------------------------------------------------

test('rehearsal --plan reads site, domain, PostgreSQL version and nginx includes from the project (X22)', () => {
  const root = makeProject({
    '.github/workflows/release.yml': 'env:\n  PROJECT: "demo"\n',
    'PROGETTO.md': '## Fatti\n- PostgreSQL in produzione: 16\n',
    'NGINX.CONF': [
      'server { listen 80 default_server; server_name _; }',
      'server {',
      '    listen 443 ssl;',
      '    server_name www.demo.example;',
      '}',
      'server {',
      '    listen 443 ssl;',
      '    server_name demo.example;',
      '    root /var/www/demo/frontend;',
      '    include conf.d/snippets/demo-headers.conf;',
      '    location / { include conf.d/snippets/demo-headers.conf; }',
      '    if (-f /var/www/demo/maintenance.flag) { return 503; }',
      '}',
      '',
    ].join('\n'),
    'deploy/nginx/demo-headers.conf': 'add_header X-Content-Type-Options nosniff always;\n',
  });
  const res = spawnSync(process.execPath, [path.join(scripts, 'rehearsal.mjs'), '--plan', '--old', '2026-10-17-1646-77a8e5b', '--new', '2026-12-12-1801-01f270f', '--path', '/it/'], { cwd: root, encoding: 'utf8' });
  assert.equal(res.status, 0, res.stdout + res.stderr);
  const plan = JSON.parse(res.stdout);
  assert.equal(plan.site, 'demo');
  assert.equal(plan.domain, 'demo.example');
  assert.equal(plan.postgres, 'postgres:16');
  assert.equal(plan.images.oldBackend, 'ghcr.io/fmc-info/demo-backend:2026-10-17-1646-77a8e5b');
  assert.equal(plan.images.newFrontend, 'ghcr.io/fmc-info/demo-frontend:2026-12-12-1801-01f270f');
  assert.deepEqual(plan.includes, [{ target: 'snippets/demo-headers.conf', source: 'deploy/nginx/demo-headers.conf' }]);
  assert.equal(plan.www, '/var/www/demo');
  assert.equal(plan.maintenanceFlag, '/var/www/demo/maintenance.flag');
  assert.deepEqual(plan.paths, ['/', '/it/']);
});

// --- False alarms of the command check: read-only commands stopped by a word (12/12/2026) ------

test('shell-guard asks for tags only when one is created, deleted or pushed, never for listing (H06, P06)', () => {
  const root = makeProject();
  for (const command of [
    'git tag',
    'git tag --sort=-creatordate',
    "git tag -l 'release-*'",
    'git tag --list --sort=-v:refname',
    'git tag --contains HEAD',
    'git tag --no-contains HEAD',
    'git tag --points-at HEAD',
    'git tag --merged main',
    'git tag -n',
    'git tag -n5',
    'git tag -v v1.0',
    "git tag --format='%(refname:short)'",
    'git tag -i --sort=v:refname',
    'git tag --column',
    'git push origin release-0.13.0',
    'git push -u origin release-fixes',
    'git describe --tags --match release-*',
  ]) {
    const res = shell(root, command);
    assert.equal(res.status, 0, command);
    assert.equal(decision(res), null, command);
  }
  for (const command of [
    'git tag release-2026-12-12-1801',
    'git tag x HEAD',
    'git tag -a release-2026-12-12-1801 -m "notes"',
    'git tag --annotate v3',
    'git tag -s v1',
    'git tag -d v1',
    'git tag -f v1',
    'git push origin release-2026-12-12-1801',
    'git push origin --tags',
    'git push --follow-tags',
    'git push origin refs/tags/v1',
  ]) {
    assert.equal(decision(shell(root, command)), 'ask', command);
  }
});

test('shell-guard lets read-only commands name committed migrations and writer words (D29, H10, H13)', () => {
  const root = makeProject({ 'django/apps/crm/migrations/0001_initial.py': 'x = 1\n', 'docs/a.md': 'x\n' });
  for (const command of [
    'grep -rn rm django/apps/crm/migrations/0001_initial.py',
    "grep -n 'install' django/apps/crm/migrations/0001_initial.py",
    'head django/apps/crm/migrations/0001_initial.py | grep touch',
    'grep -rn "write_text" django/',
    "grep -rn 'writeFileSync' angular/src",
    'git log -S "write_text" --oneline',
    'bash -n templates/server/update-site.sh',
  ]) {
    const res = shell(root, command);
    assert.equal(res.status, 0, `${command}\n${res.stderr}`);
    assert.equal(decision(res), null, command);
  }
  // The real writes stay blocked.
  for (const command of [
    'rm django/apps/crm/migrations/0001_initial.py',
    'cp /tmp/x django/apps/crm/migrations/0001_initial.py',
    'echo x >> django/apps/crm/migrations/0001_initial.py',
    'python -c "open(\'docs/a.md\', \'w\').write(\'x\')"',
    'node -e "require(\'fs\').writeFileSync(\'docs/a.md\', \'x\')"',
  ]) {
    assert.equal(shell(root, command).status, 2, command);
  }
  assert.equal(decision(shell(root, 'bash templates/server/update-site.sh demo 2026-12-12-1801-01f270f')), 'ask');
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

test('shell-guard lets the executable bit go away on a committed migration, never the content (D29, G09)', () => {
  const root = makeProject({ 'django/apps/crm/migrations/0001_initial.py': 'x = 1\n' });
  for (const command of [
    'git update-index --chmod=-x django/apps/crm/migrations/0001_initial.py',
    'chmod -x django/apps/crm/migrations/0001_initial.py',
    'chmod a-x django/apps/crm/migrations/0001_initial.py',
    'chmod 644 django/apps/crm/migrations/0001_initial.py',
  ]) {
    assert.equal(shell(root, command).status, 0, command);
  }
  for (const command of [
    'chmod +x django/apps/crm/migrations/0001_initial.py',
    'chmod 755 django/apps/crm/migrations/0001_initial.py',
    'echo x >> django/apps/crm/migrations/0001_initial.py',
  ]) {
    assert.equal(shell(root, command).status, 2, command);
  }
});

test('shell-guard applies Q24 and Q26 only to the main of the project repository, not of a package (23)', () => {
  const root = makeProject({ 'HANDOFF.md': '# Handoff\n', 'docs/standardizzazione.md': '# Standardizzazione\n\nStato: in corso\n' });
  spawnSync('git', ['remote', 'add', 'origin', 'https://github.com/FMC-info/website_demo.git'], { cwd: root });
  spawnSync('git', ['remote', 'add', 'pkg', 'git@github.com:FMC-info/fmc-django.git'], { cwd: root });
  // The package: only the usual confirmation, the standardization of the project does not count.
  for (const command of [
    'gh pr merge 1 --repo FMC-info/fmc-django',
    'gh pr merge --repo=fmc-info/fmc-django 1 --merge',
    'gh pr merge -R FMC-info/fmc-django 1',
    'gh pr merge https://github.com/FMC-info/fmc-django/pull/1',
    'git push pkg main',
  ]) {
    const res = shell(root, command);
    assert.equal(res.status, 0, `${command}\n${res.stderr}`);
    assert.equal(decision(res), 'ask', command);
  }
  // The project itself: still blocked while the standardization is in progress.
  for (const command of ['gh pr merge 3', 'gh pr merge 3 --repo FMC-info/website_demo', 'git push origin main']) {
    const res = shell(root, command);
    assert.equal(res.status, 2, command);
    assert.match(res.stderr, /standardization is still in progress/);
  }
});

// --- scripts/run-rule-tests.py and the rule tests of templates/tests/ (B-1, B-2, B-3) ----------

/** A Python with Django, DRF and python-decouple (the CI installs them), or '' to skip. */
const djangoPython = (() => {
  // FMC_TEST_PYTHON: a virtualenv's python, to run these tests locally.
  for (const python of [process.env.FMC_TEST_PYTHON, ...(isWindows ? ['python', 'py'] : ['python3', 'python'])].filter(Boolean)) {
    const res = spawnSync(python, ['-c', 'import django, rest_framework, decouple'], { encoding: 'utf8' });
    if (res.status === 0) return python;
  }
  return '';
})();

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
      cwd: path.join(root, 'django'), encoding: 'utf8', env: { ...process.env, SECRET_KEY: 'not-a-real-key-for-the-test' },
    });
    return res.stdout + res.stderr;
  };
  // No layers: no app imports another app, as before the layers existed.
  let out = run('[]');
  assert.match(out, /FAILED/, out);
  assert.match(out, /billing[\\/]services\.py: apps\.shop\.models/);
  assert.match(out, /crm[\\/]services\.py: apps\.shop\.Supplier/);
  // shop below billing: billing may import it; crm is not listed, so its dynamic lookup still fails.
  out = run('[{"apps.shop"}, {"apps.billing"}]');
  assert.doesNotMatch(out, /billing[\\/]services\.py/);
  assert.match(out, /crm[\\/]services\.py: apps\.shop\.Supplier/);
  // Both above shop: green. The same layer or the wrong direction: red again.
  assert.match(run('[{"apps.shop"}, {"apps.billing", "apps.crm"}]'), /\nOK/);
  assert.match(run('[{"apps.shop", "apps.billing"}, {"apps.crm"}]'), /billing[\\/]services\.py: apps\.shop\.models/);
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

// --- 0.21.2: scripts in place of model steps (X37-X42) ---------------------------------------

/** Run a plugin script from the project root, like the commands do. */
function runScript(script, args, root, extraEnv = {}) {
  return spawnSync(process.execPath, [path.join(scripts, script), ...args], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, ...extraEnv },
  });
}
const gitIn = (root, ...args) => spawnSync('git', ['-c', 'user.email=test@example.com', '-c', 'user.name=test', ...args], { cwd: root, encoding: 'utf8' });

test('commit-prep groups the files by area, leaves out work files and blocks secrets (X37)', () => {
  const root = makeProject({ 'django/apps/crm/models.py': 'x = 1\n', 'angular/src/app.ts': 'export {};\n' });
  write(root, 'django/apps/crm/models.py', 'x = 2\n');
  write(root, 'angular/src/app/home.ts', 'export const home = 1;\n');
  write(root, 'screenshot.png', 'png');
  write(root, '.playwright-mcp/page.yml', 'log');
  write(root, '.env', 'SECRET_KEY=abc\n');
  write(root, 'django/config/keys.py', 'API_KEY = "abcd1234efgh5678"\n');

  const blocked = runScript('commit-prep.mjs', ['--json'], root);
  assert.equal(blocked.status, 1, blocked.stderr);
  const report = JSON.parse(blocked.stdout);
  assert.deepEqual(report.blocked.map((b) => b.file).sort(), ['.env', 'django/config/keys.py']);
  assert.deepEqual(report.leaveOut.map((b) => b.file).sort(), ['.playwright-mcp/page.yml', 'screenshot.png']);
  assert.deepEqual(Object.keys(report.areas).sort(), ['backend', 'frontend']);
  assert.ok(report.areas.backend.includes('django/apps/crm/models.py'));

  rmSync(path.join(root, '.env'));
  rmSync(path.join(root, 'django', 'config', 'keys.py'));
  const clean = runScript('commit-prep.mjs', [], root);
  assert.equal(clean.status, 0, clean.stdout);
  assert.match(clean.stdout, /2 areas: check whether this is one piece of work or several commits/);
  assert.match(clean.stdout, /Not in \.gitignore yet: \.playwright-mcp\/, screenshot\.png/);
});

test('verify-stamp writes the "Ultima verifica:" line that shell-guard reads, and refuses uncommitted work (X40)', () => {
  const root = makeProject({ 'HANDOFF.md': '# Stato del lavoro\n\n## In attesa\n\n## In corso\n- fase 3\n\n## Da fare\n' });
  const head = gitIn(root, 'rev-parse', 'HEAD').stdout.trim();
  const first = runScript('verify-stamp.mjs', ['main', 'PULITO'], root);
  assert.equal(first.status, 0, first.stderr);
  let handoff = readFileSync(path.join(root, 'HANDOFF.md'), 'utf8');
  assert.match(handoff, new RegExp(`## In corso\\n- Ultima verifica: main ${head} \\d{4}-\\d{2}-\\d{2} PULITO\\n- fase 3`));
  // The same regex as shell-guard.mjs.
  assert.match(handoff, /Ultima verifica:\s*\S+\s+([0-9a-f]{7,40})\s+\S+\s+(PULITO|SOLO AVVISI|DA CORREGGERE)/);

  // A second verification replaces the line; HANDOFF.md itself may be uncommitted.
  assert.equal(runScript('verify-stamp.mjs', ['main', 'SOLO-AVVISI'], root).status, 0);
  handoff = readFileSync(path.join(root, 'HANDOFF.md'), 'utf8');
  assert.equal(handoff.match(/Ultima verifica:/g).length, 1);
  assert.match(handoff, /SOLO AVVISI/);

  write(root, 'django/x.py', 'x = 1\n');
  const dirty = runScript('verify-stamp.mjs', ['main', 'PULITO'], root);
  assert.equal(dirty.status, 1);
  assert.match(dirty.stderr, /uncommitted changes in django\/x\.py/);
  assert.equal(runScript('verify-stamp.mjs', ['main', 'BENE'], root).status, 2);
});

test('branch-close-check says yes only with the commits, a clean tree, the branch row and the verification (X39)', () => {
  const root = makeProject({ 'HANDOFF.md': '# Stato del lavoro\n\n## In corso\n' });
  const base = gitIn(root, 'rev-parse', '--abbrev-ref', 'HEAD').stdout.trim();
  gitIn(root, 'checkout', '-q', '-b', 'std/1-sicurezza');
  write(root, 'django/a.py', 'a = 1\n');
  gitIn(root, 'add', 'django/a.py');
  gitIn(root, 'commit', '-q', '-m', 'phase 1');
  const phase = gitIn(root, 'rev-parse', 'HEAD').stdout.trim();
  write(root, 'HANDOFF.md', `# Stato del lavoro\n\n## In corso\n- Ultima verifica: ${base} ${phase} 2026-12-16 SOLO AVVISI\n- std/1-sicurezza: chiuso, ultimo commit ${phase.slice(0, 7)}, verifica SOLO AVVISI\n`);
  gitIn(root, 'add', 'HANDOFF.md');
  gitIn(root, 'commit', '-q', '-m', 'close');

  const ok = runScript('branch-close-check.mjs', [base, 'std/1-sicurezza', '--commits', phase.slice(0, 7)], root);
  assert.equal(ok.status, 0, ok.stdout);
  assert.match(ok.stdout, /YES/);

  const unknown = runScript('branch-close-check.mjs', [base, 'std/1-sicurezza', '--commits', 'deadbee', '--json'], root);
  assert.equal(unknown.status, 1);
  assert.equal(JSON.parse(unknown.stdout).checks.find((c) => c.what === 'reported commits present').ok, false);

  write(root, 'django/b.py', 'b = 1\n');
  const dirty = runScript('branch-close-check.mjs', [base, 'std/1-sicurezza'], root);
  assert.equal(dirty.status, 1);
  assert.match(dirty.stdout, /MISS clean working tree: django\/b\.py/);
  rmSync(path.join(root, 'django', 'b.py'));

  // A verification that asks for fixes is not a closed branch.
  write(root, 'HANDOFF.md', `# Stato del lavoro\n\n## In corso\n- Ultima verifica: ${base} ${phase} 2026-12-16 DA CORREGGERE\n- std/1-sicurezza: ${phase.slice(0, 7)}\n`);
  gitIn(root, 'commit', '-q', '-am', 'red verification');
  const red = runScript('branch-close-check.mjs', [base, 'std/1-sicurezza'], root);
  assert.equal(red.status, 1);
  assert.match(red.stdout, /MISS verification of the branch: result DA CORREGGERE/);
  assert.equal(runScript('branch-close-check.mjs', [base, 'no-such-branch'], root).status, 2);
});

test('wait-ci reports green, red with the failed job and step, and no run (X38)', () => {
  const root = makeProject({ 'django/a.py': 'a = 1\n' });
  const branch = gitIn(root, 'rev-parse', '--abbrev-ref', 'HEAD').stdout.trim();
  const fakeDir = mkdtempSync(path.join(tmpdir(), 'fmc-gh-'));
  const fake = path.join(fakeDir, 'gh.mjs');
  writeFileSync(fake, [
    "const mode = process.env.FAKE_GH_MODE;",
    "const [cmd, sub] = process.argv.slice(2);",
    "if (cmd === 'run' && sub === 'list') {",
    "  const runs = mode === 'none' ? [] : [",
    "    { databaseId: 1, status: 'completed', conclusion: 'success', workflowName: 'CI', url: 'https://example.test/1' },",
    "    { databaseId: 2, status: 'completed', conclusion: mode === 'red' ? 'failure' : 'success', workflowName: 'Release', url: 'https://example.test/2' },",
    "  ];",
    "  process.stdout.write(JSON.stringify(runs));",
    "} else if (cmd === 'run' && sub === 'view') {",
    "  process.stdout.write(JSON.stringify({ jobs: [",
    "    { name: 'backend', conclusion: 'success', steps: [] },",
    "    { name: 'frontend', conclusion: 'failure', steps: [{ name: 'Install', conclusion: 'success' }, { name: 'Unit tests', conclusion: 'failure' }] },",
    "  ] }));",
    "}",
  ].join('\n'));
  const env = (mode) => ({ FMC_GH: fake, FAKE_GH_MODE: mode, FMC_CI_POLL_MS: '10', FMC_CI_NO_RUN_MS: '50' });

  const green = runScript('wait-ci.mjs', [branch], root, env('green'));
  assert.equal(green.status, 0, green.stdout + green.stderr);
  assert.match(green.stdout, /wait-ci: GREEN/);

  const red = runScript('wait-ci.mjs', [branch, '--json'], root, env('red'));
  assert.equal(red.status, 1);
  assert.deepEqual(JSON.parse(red.stdout).failures, [{ workflow: 'Release', job: 'frontend', step: 'Unit tests' }]);

  const none = runScript('wait-ci.mjs', [branch], root, env('none'));
  assert.equal(none.status, 3);
  assert.match(none.stdout, /wait-ci: NONE/);
  assert.equal(runScript('wait-ci.mjs', ['no-such-branch'], root, env('green')).status, 2);
});

test('env-check lists what is missing, and session start reports only what every task needs (X42)', () => {
  const root = makeProject({ 'django/manage.py': '', 'angular/package.json': '{}' });
  const result = runScript('env-check.mjs', ['--json'], root);
  assert.equal(result.status, 1);
  const items = Object.fromEntries(JSON.parse(result.stdout).map((i) => [i.name, i]));
  assert.equal(items.python.ok, false);
  assert.equal(items.node_modules.ok, false);
  assert.equal(items.docker.needed, false);
  assert.match(items.git.detail, /^branch \S+, clean$/);

  const start = runHook('session-start.mjs', {}, root);
  assert.match(start.stdout, /fmc: missing in this environment: python .*node_modules/);
  assert.doesNotMatch(start.stdout, /docker|\bgh\b/);
});

test('update-report puts versions, sync and check-rules errors per rule in one report (X41)', () => {
  const root = makeProject({
    'django/manage.py': '',
    'django/apps/crm/serializers.py': 'class S:\n    fields = "__all__"\n',
    'HANDOFF.md': '## In corso\n- Aggiornamento standard 0.20.0: fatto fino al passo 2\n',
  });
  const result = runScript('update-report.mjs', ['--offline', '--skip-tests', '--json'], root);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.versions.project, '0.0.0');
  assert.match(report.versions.progress, /fatto fino al passo 2/);
  assert.ok(report.sync.files.length > 0, JSON.stringify(report.sync));
  assert.equal(report.checkRules.errorsByRule.D13, 1);
  assert.equal(report.ruleTests.skipped, 'not run (--skip-tests)');
  const plain = runScript('update-report.mjs', ['--offline', '--skip-tests'], root);
  assert.match(plain.stdout, /3b\. check-rules \(plugin [\d.]+\): \d+ errors/);
  assert.equal(runScript('update-report.mjs', ['--offline'], makeProject({ 'README.md': '' })).status, 2);
});

// --- 0.21.3: /fmc:avvia-server and /fmc:stato (C22, C23) -------------------------------------

test('dev-servers starts only the servers that are off, reports them and stops the whole tree (C22)', async () => {
  const fakeDir = mkdtempSync(path.join(tmpdir(), 'fmc-srv-'));
  const server = path.join(fakeDir, 'server.mjs');
  writeFileSync(server, "import http from 'node:http';\nhttp.createServer((q, s) => s.end('ok')).listen(Number(process.argv[2]), '127.0.0.1');\n");
  const base = 20000 + Math.floor(Math.random() * 20000);
  const devServers = {
    backend: { port: base, command: [process.execPath, server, '{port}'] },
    frontend: { port: base + 1, command: [process.execPath, server, '{port}'] },
    requires: [{ name: 'Photon tunnel', port: base + 2, hint: 'ssh -N -L 2322:127.0.0.1:2322 server' }],
  };
  const root = makeProject({
    'django/manage.py': '',
    'django/.env': 'DEBUG=1\n',
    'angular/package.json': '{}',
    '.claude/fmc.json': JSON.stringify({ devServers }),
  });
  const env = { FMC_DEV_WAIT: '20' };
  try {
    const start = runScript('dev-servers.mjs', ['--json'], root, env);
    assert.equal(start.status, 0, start.stdout + start.stderr);
    const started = JSON.parse(start.stdout);
    assert.deepEqual(started.servers.map((s) => [s.name, s.started, s.on]), [['backend', true, true], ['frontend', true, true]]);
    assert.ok(started.messages.some((m) => /warn Photon tunnel does not answer.*ssh -N -L/.test(m)));
    assert.ok(existsSync(path.join(root, '.claude', 'dev-servers', 'backend.log')));

    // Already running: nothing started a second time.
    const again = JSON.parse(runScript('dev-servers.mjs', ['--json'], root, env).stdout);
    assert.deepEqual(again.servers.map((s) => s.started), [false, false]);
    const status = JSON.parse(runScript('dev-servers.mjs', ['--status', '--json'], root).stdout);
    assert.deepEqual(status.servers.map((s) => s.on), [true, true]);
  } finally {
    const stop = runScript('dev-servers.mjs', ['--stop'], root);
    assert.match(stop.stdout, /stopped backend/);
  }
  await new Promise((r) => setTimeout(r, 1500));
  const after = JSON.parse(runScript('dev-servers.mjs', ['--status', '--json'], root).stdout);
  assert.deepEqual(after.servers.map((s) => s.on), [false, false]);
});

test('dev-servers --lan starts the servers on 0.0.0.0, prints the network addresses and warns about ALLOWED_HOSTS (C22)', async () => {
  const fakeDir = mkdtempSync(path.join(tmpdir(), 'fmc-srv-'));
  const server = path.join(fakeDir, 'server.mjs');
  // Listens on the host the script passes: {host} is 0.0.0.0 with --lan.
  writeFileSync(server, "import http from 'node:http';\nhttp.createServer((q, s) => s.end('ok')).listen(Number(process.argv[2]), process.argv[3]);\n");
  const base = 20000 + Math.floor(Math.random() * 20000);
  const devServers = {
    backend: { port: base, command: [process.execPath, server, '{port}', '{host}'] },
    frontend: { port: base + 1, command: [process.execPath, server, '{port}', '{host}'] },
  };
  const root = makeProject({ 'django/manage.py': '', 'django/.env': 'DEBUG=1\n', 'angular/package.json': '{}', '.claude/fmc.json': JSON.stringify({ devServers }) });
  const addresses = Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'));
  try {
    const start = runScript('dev-servers.mjs', ['--lan'], root, { FMC_DEV_WAIT: '20' });
    assert.equal(start.status, 0, start.stdout + start.stderr);
    if (addresses.length) {
      const ip = addresses[0].address;
      assert.match(start.stdout, new RegExp(`lan  open from a device on the same network: http://${ip.replace(/\./g, '\\.')}:${base + 1}/`));
      assert.match(start.stdout, /DJANGO_ALLOWED_HOSTS .*Claude never does/);
      // Reachable on the network address, not only on 127.0.0.1.
      const reachable = await new Promise((resolve) => {
        const socket = net.connect({ host: ip, port: base + 1 }, () => { socket.destroy(); resolve(true); });
        socket.on('error', () => resolve(false));
      });
      assert.equal(reachable, true);
    } else {
      assert.match(start.stdout, /no network address found/);
    }
  } finally {
    runScript('dev-servers.mjs', ['--stop'], root);
  }
  await new Promise((r) => setTimeout(r, 1500));
});

test('check-rules: no native dialogs of the browser in the Angular code (U29, X47)', () => {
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
  assert.deepEqual(found, ['error:x.ts:6', 'error:x.ts:7', 'error:x.ts:8', 'warning:editor.ts:5']);
});

test('session-start suggests docs/invarianti.md when PROGETTO.md is too long because of the invariants (Q29)', () => {
  const rows = Array.from({ length: 40 }, (_, i) => `| INV${String(i + 1).padStart(2, '0')} | ${'x'.repeat(500)} | D1 | a.py | test_a |`).join('\n');
  const project = `# demo\n\n## Fatti\n\n## Invarianti di dominio\n\n| ID | Invariante | Perché | Dove | Test |\n|---|---|---|---|---|\n${rows}\n\n## Avvio in sviluppo\n`;
  const root = makeProject({ '.claude/standards/VERSION': '0.0.0\n', 'PROGETTO.md': project });
  const out = runHook('session-start.mjs', {}, root).stdout;
  assert.match(out, /PROGETTO\.md holds 40 domain invariants: suggest moving the table to docs\/invarianti\.md/);
  // Already moved: no suggestion.
  write(root, 'docs/invarianti.md', '# Invarianti di dominio\n');
  assert.doesNotMatch(runHook('session-start.mjs', {}, root).stdout, /domain invariants/);
});

test('dev-servers stops before starting anything without django/.env or with a migrate step (C22)', () => {
  const noEnv = makeProject({ 'django/manage.py': '' });
  const missing = runScript('dev-servers.mjs', [], noEnv);
  assert.equal(missing.status, 2);
  assert.match(missing.stdout, /django\/\.env is missing.*Claude never writes \.env/);

  const migrating = makeProject({
    'django/manage.py': '',
    'django/.env': 'DEBUG=1\n',
    '.claude/fmc.json': JSON.stringify({ devServers: { backend: { before: [['python', 'manage.py', 'migrate']] } } }),
  });
  const refused = runScript('dev-servers.mjs', [], migrating);
  assert.equal(refused.status, 2);
  assert.match(refused.stdout, /never migrates or deletes data/);
});

test('status shows rules version, std/ branches, verification, CI and holds (C23)', () => {
  const root = makeProject({
    'docs/standardizzazione.md': '# Standardizzazione\n\nStato: in corso\n',
    'HANDOFF.md': '# Stato del lavoro\n\n## In attesa\nFermi decisi dall\'utente.\n- 2026-12-16 non unire su main: prova a mano\n\n## In corso\n',
  });
  const base = gitIn(root, 'rev-parse', '--abbrev-ref', 'HEAD').stdout.trim();
  gitIn(root, 'checkout', '-q', '-b', 'std/1-sicurezza');
  const head = gitIn(root, 'rev-parse', 'HEAD').stdout.trim();
  write(root, 'HANDOFF.md', `# Stato del lavoro\n\n## In attesa\nFermi decisi dall'utente.\n- 2026-12-16 non unire su main: prova a mano\n\n## In corso\n- Ultima verifica: ${base} ${head} 2026-12-16 SOLO AVVISI\n- std/1-sicurezza: ${head}, chiuso, verifica SOLO AVVISI\n- Macro-parte 2 su \`std/2-backend\`, aperta dopo la verifica SOLO AVVISI di std/1\n`);
  gitIn(root, 'commit', '-q', '-am', 'close 1');
  gitIn(root, 'checkout', '-q', '-b', 'std/2-backend');
  const fakeDir = mkdtempSync(path.join(tmpdir(), 'fmc-gh-'));
  const fake = path.join(fakeDir, 'gh.mjs');
  writeFileSync(fake, "process.stdout.write(JSON.stringify([{ status: 'completed', conclusion: 'success', workflowName: 'CI', headSha: 'abcdef1234', createdAt: '2026-12-16T10:00:00Z' }]));\n");

  const result = runScript('status.mjs', ['--json'], root, { FMC_GH: fake });
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.rules.project, '0.0.0');
  assert.equal(report.rules.upToDate, false);
  assert.equal(report.standardization.state, 'in corso');
  // std/1 has the commit that wrote HANDOFF.md after the verified one; std/2 has no row.
  assert.deepEqual(report.standardization.branches.map((b) => [b.name, b.state, b.closed, b.current]), [['std/1-sicurezza', 'reopened', false, false], ['std/2-backend', 'unknown', false, true]]);
  assert.equal(report.verification.result, 'SOLO AVVISI');
  assert.equal(report.ci.branch, 'std/2-backend');
  assert.match(report.ci.status, /^success \(CI, abcdef1/);
  assert.deepEqual(report.holds, ['2026-12-16 non unire su main: prova a mano']);
  const text = runScript('status.mjs', ['--no-ci'], root).stdout;
  assert.match(text, /reopened std\/1-sicurezza \w+ [\d-]+ \(1 commit after the verification\)/);
  assert.match(text, /unknown  std\/2-backend \w+ [\d-]+ \(no row in HANDOFF\.md\) <- current/);
});

/** Project with one std/ branch per case and the HANDOFF.md rows of `rows(commits)` on main. */
function statusCases(rows) {
  const root = makeProject({ 'docs/standardizzazione.md': 'Stato: in corso\n' });
  const main = gitIn(root, 'rev-parse', '--abbrev-ref', 'HEAD').stdout.trim();
  const commits = {};
  for (const name of ['std/1-closed', 'std/2-reopened', 'std/3-norow', 'std/4-nocommit', 'std/5-open', 'std/6-notclosed', 'std/7-elsewhere', 'std/8-riaperto']) {
    gitIn(root, 'checkout', '-q', '-b', name, main);
    write(root, `${name.replace('/', '-')}.txt`, 'work\n');
    gitIn(root, 'add', '-A');
    gitIn(root, 'commit', '-q', '-m', `work on ${name}`);
    commits[name] = gitIn(root, 'rev-parse', '--short', 'HEAD').stdout.trim();
  }
  // std/2 and std/8 go on after the verified commit.
  for (const name of ['std/2-reopened', 'std/8-riaperto']) {
    gitIn(root, 'checkout', '-q', name);
    for (const n of [1, 2]) {
      write(root, `more-${n}.txt`, `${n}\n`);
      gitIn(root, 'add', '-A');
      gitIn(root, 'commit', '-q', '-m', `more ${n}`);
    }
  }
  gitIn(root, 'checkout', '-q', main);
  write(root, 'HANDOFF.md', `# Stato del lavoro\n\n## In corso\n${rows(commits)}\n`);
  return root;
}

test('status: a std/ branch is closed only when the verified commit of its HANDOFF.md row is its last commit (C23, B-24 of bartolomeo)', () => {
  const root = statusCases((c) => [
    `- \`std/1-closed\`: \`${c['std/1-closed']}\`, SOLO AVVISI, CI verde.`,
    `- \`std/2-reopened\`: \`${c['std/2-reopened']}\`, PULITO.`,
    // std/3: no row; a sentence that only names the branch does not count.
    '- La macro-parte su `std/3-norow` è chiusa.',
    '- `std/4-nocommit`: chiuso.',
    `- \`std/5-open\`: \`${c['std/5-open']}\`, DA CORREGGERE.`,
    `- \`std/6-notclosed\`: \`${c['std/6-notclosed']}\`, non chiuso.`,
    `- \`std/7-elsewhere\`: \`${c['std/1-closed']}\`, SOLO AVVISI.`,
    `- \`std/8-riaperto\`: **riaperto** dopo \`${c['std/8-riaperto']}\`.`,
  ].join('\n'));
  const report = JSON.parse(runScript('status.mjs', ['--no-ci', '--json'], root).stdout);
  const states = Object.fromEntries(report.standardization.branches.map((b) => [b.name, [b.state, b.closed, b.detail ?? '']]));
  assert.deepEqual(states, {
    'std/1-closed': ['closed', true, ''],
    'std/2-reopened': ['reopened', false, '2 commits after the verification'],
    'std/3-norow': ['unknown', false, 'no row in HANDOFF.md'],
    'std/4-nocommit': ['unknown', false, 'no verified commit in the row of HANDOFF.md'],
    'std/5-open': ['open', false, ''],
    'std/6-notclosed': ['open', false, ''],
    'std/7-elsewhere': ['unknown', false, `verified commit ${report.standardization.branches[0].commit} is not on the branch`],
    'std/8-riaperto': ['reopened', false, '2 commits after the verification'],
  });
  // The current branch is shown with its state, never instead of it.
  gitIn(root, 'checkout', '-q', 'std/1-closed');
  assert.match(runScript('status.mjs', ['--no-ci'], root).stdout, /closed   std\/1-closed \w+ [\d-]+ <- current/);
});

// --- 0.21.4: agents log, fmc:migrator (X43, T18) ---------------------------------------------

test('agents log records calls with the agent file model and effort, stops with duration, resumes and failures (X43)', () => {
  const root = makeProject({});
  // agents-log.mjs reads its mode from argv: run it like hooks.json does.
  const runLog = (mode, payload) => spawnSync(process.execPath, [path.join(scripts, 'agents-log.mjs'), mode], { input: JSON.stringify({ cwd: root, ...payload }), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: root } });
  const call = runLog('call', {
    tool_name: 'Agent',
    tool_input: { subagent_type: 'fmc:reviewer', description: 'review', prompt: '...' },
    tool_response: { agentId: 'a1', totalDurationMs: 42000, totalToolUseCount: 17, usage: { input_tokens: 1000, output_tokens: 200 } },
  });
  assert.equal(call.status, 0, call.stderr);
  runLog('call', { tool_name: 'Agent', tool_input: { subagent_type: 'fmc:reviewer', effort: 'high' }, tool_response: { agentId: 'a2', totalDurationMs: 60000, totalToolUseCount: 30 } });
  runLog('failed', { tool_name: 'Agent', tool_input: { subagent_type: 'fmc:backend' }, error: 'Agent stopped: usage limit\nmore' });
  runLog('resume', { tool_name: 'SendMessage', tool_input: { to: 'a2', message: 'fix the test' } });
  const track = (mode, payload) => spawnSync(process.execPath, [path.join(scripts, 'agents-tracker.mjs'), mode], { input: JSON.stringify({ cwd: root, session_id: 's1', ...payload }), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: root } });
  track('start', { agent_id: 'bg1', agent_type: 'fmc:migrator' });
  track('stop', { agent_id: 'bg1', agent_type: 'fmc:migrator', last_assistant_message: '\nMigrazione crm 0007: PASS avanti e indietro\naltro' });

  const lines = readFileSync(path.join(root, '.claude', 'agents-log.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const events = lines.map((l) => l.event);
  assert.deepEqual(events, ['call', 'call', 'failed', 'resume', 'stop']);
  assert.equal(lines[1].model, 'sonnet'); // from agents/reviewer.md
  assert.equal(lines[1].effort, 'high'); // passed at launch, wins over the file
  assert.equal(lines[0].effort, 'medium');
  assert.equal(lines[2].error, 'Agent stopped: usage limit');
  assert.equal(lines[4].agentType, 'fmc:migrator');
  assert.equal(typeof lines[4].durationMs, 'number');
  assert.equal(lines[4].last, 'Migrazione crm 0007: PASS avanti e indietro');

  const report = JSON.parse(runScript('agents-report.mjs', ['--json'], root).stdout);
  const byAgent = Object.fromEntries(report.agents.map((a) => [a.agent, a]));
  assert.equal(byAgent['fmc:reviewer'].runs, 2);
  assert.equal(byAgent['fmc:reviewer'].resumes, 1);
  assert.equal(byAgent['fmc:reviewer'].avgSeconds, 51);
  assert.equal(byAgent['fmc:reviewer'].avgToolUses, 24);
  assert.equal(byAgent['fmc:backend'].failures, 1);
  assert.equal(byAgent['fmc:migrator'].runs, 1);
  assert.match(runScript('agents-report.mjs', [], root).stdout, /Tokens are not totals/);

  // Projects not under fmc-standards: no log at all.
  const plain = makeProject({}, { standardized: false });
  spawnSync(process.execPath, [path.join(scripts, 'agents-log.mjs'), 'call'], { input: JSON.stringify({ cwd: plain, tool_input: { subagent_type: 'x' } }), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: plain } });
  assert.equal(existsSync(path.join(plain, '.claude', 'agents-log.jsonl')), false);
  assert.equal(runScript('agents-report.mjs', [], plain).status, 1);
});

test('migration-roundtrip finds the migration before the one to test and refuses wrong arguments (T18)', async () => {
  const { previousMigration } = await import(pathToFileURL(path.join(scripts, 'migration-roundtrip.mjs')).href);
  const root = makeProject({
    'django/manage.py': '',
    'django/apps/crm/migrations/__init__.py': '',
    'django/apps/crm/migrations/0001_initial.py': '',
    'django/apps/crm/migrations/0002_year.py': '',
    'django/apps/crm/migrations/0003_split_codes.py': '',
  });
  const dir = path.join(root, 'django', 'apps', 'crm', 'migrations');
  assert.deepEqual(previousMigration(dir, '0003'), { migration: '0003_split_codes', previous: '0002_year' });
  assert.deepEqual(previousMigration(dir, '0002_year'), { migration: '0002_year', previous: '0001_initial' });
  assert.deepEqual(previousMigration(dir, '0001_initial.py'), { migration: '0001_initial', previous: 'zero' });
  assert.equal(previousMigration(dir, '0009'), null);
  assert.equal(runScript('migration-roundtrip.mjs', [], root).status, 2);
  assert.match(runScript('migration-roundtrip.mjs', ['crm', '0009'], root).stdout, /migration 0009 not found/);
  // No config/settings/test.py: PostgreSQL is not available, and the script says the test did not run.
  const skipped = runScript('migration-roundtrip.mjs', ['crm', '0003'], root);
  assert.equal(skipped.status, 3);
  assert.match(skipped.stdout, /NOT run/);
});

/** Docker that answers and a Python with Django and psycopg: only then the real round trip runs. */
const roundtripPython = (() => {
  if (isWindows || !djangoPython) return '';
  if (spawnSync('docker', ['info'], { encoding: 'utf8' }).status !== 0) return '';
  return spawnSync(djangoPython, ['-c', 'import psycopg'], { encoding: 'utf8' }).status === 0 ? djangoPython : '';
})();

test('migration-roundtrip migrates forward, back and forward again on a real PostgreSQL (T18)', { skip: roundtripPython ? false : 'needs Linux, Docker and a Python with Django and psycopg' }, () => {
  const testSettings = [
    'import os',
    'SECRET_KEY = "test-not-a-secret"',
    'INSTALLED_APPS = ["django.contrib.contenttypes", "apps.crm"]',
    'DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"',
    'if os.environ.get("DB_ENGINE") == "postgres":',
    '    DATABASES = {"default": {"ENGINE": "django.db.backends.postgresql", "NAME": os.environ["DB_NAME"], "USER": os.environ["DB_USER"], "PASSWORD": os.environ["DB_PASSWORD"], "HOST": os.environ["DB_HOST"], "PORT": os.environ["DB_PORT"]}}',
    'else:',
    '    DATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}}',
    '',
  ].join('\n');
  const migration = (reverse) => [
    'from django.db import migrations, models',
    '',
    '',
    'def forwards(apps, schema_editor):',
    '    Invoice = apps.get_model("crm", "Invoice")',
    '    for invoice in Invoice.objects.all():',
    '        invoice.year = int(invoice.code[:4])',
    '        invoice.save()',
    '',
    '',
    'class Migration(migrations.Migration):',
    '    dependencies = [("crm", "0001_initial")]',
    `    operations = [migrations.AddField("invoice", "year", models.IntegerField(null=True)), migrations.RunPython(forwards${reverse ? ', migrations.RunPython.noop' : ''})]`,
    '',
  ].join('\n');
  const root = makeProject({
    'django/manage.py': 'import os, sys\nos.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.test")\nfrom django.core.management import execute_from_command_line\nexecute_from_command_line(sys.argv)\n',
    'django/config/__init__.py': '',
    'django/config/settings/__init__.py': '',
    'django/config/settings/test.py': testSettings,
    'django/apps/__init__.py': '',
    'django/apps/crm/__init__.py': '',
    'django/apps/crm/apps.py': 'from django.apps import AppConfig\n\n\nclass CrmConfig(AppConfig):\n    name = "apps.crm"\n    label = "crm"\n',
    'django/apps/crm/models.py': 'from django.db import models\n\n\nclass Invoice(models.Model):\n    code = models.CharField(max_length=20)\n    year = models.IntegerField(null=True)\n',
    'django/apps/crm/migrations/__init__.py': '',
    'django/apps/crm/migrations/0001_initial.py': 'from django.db import migrations, models\n\n\nclass Migration(migrations.Migration):\n    initial = True\n    dependencies = []\n    operations = [migrations.CreateModel(name="Invoice", fields=[("id", models.BigAutoField(primary_key=True)), ("code", models.CharField(max_length=20))])]\n',
    'django/apps/crm/migrations/0002_year.py': migration(true),
  });
  // The script uses the project's virtualenv, or python3 without one. When the test Python is in a
  // virtualenv (FMC_TEST_PYTHON locally), point django/.venv at it; in the CI python3 is the one.
  const prefixes = spawnSync(roundtripPython, ['-c', 'import sys; print(sys.prefix); print(sys.base_prefix)'], { encoding: 'utf8' }).stdout.split(/\r?\n/);
  if (prefixes[0] && prefixes[0] !== prefixes[1]) symlinkSync(prefixes[0], path.join(root, 'django', '.venv'));
  const ok = runScript('migration-roundtrip.mjs', ['crm', '0002', '--json'], root);
  assert.equal(ok.status, 0, ok.stdout);
  assert.deepEqual(JSON.parse(ok.stdout).steps.map((s) => [s.name, s.ok]), [['forward to the latest state', true], ['backward: crm to 0001_initial', true], ['check: crm 0002_year is unapplied', true], ['forward again: crm to 0002_year', true]]);

  write(root, 'django/apps/crm/migrations/0002_year.py', migration(false));
  const irreversible = runScript('migration-roundtrip.mjs', ['crm', '0002'], root);
  assert.equal(irreversible.status, 1);
  assert.match(irreversible.stdout, /FAIL backward: crm to 0001_initial[\s\S]*IrreversibleError/);
});

test('migration-roundtrip goes back to the dependency in the graph, not to a replaced migration (T18, B-25 of bartolomeo)', { skip: roundtripPython ? false : 'needs Linux, Docker and a Python with Django and psycopg' }, () => {
  const testSettings = [
    'import os',
    'SECRET_KEY = "test-not-a-secret"',
    'INSTALLED_APPS = ["django.contrib.contenttypes", "apps.account"]',
    'DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"',
    'DATABASES = {"default": {"ENGINE": "django.db.backends.postgresql", "NAME": os.environ["DB_NAME"], "USER": os.environ["DB_USER"], "PASSWORD": os.environ["DB_PASSWORD"], "HOST": os.environ["DB_HOST"], "PORT": os.environ["DB_PORT"]}}',
    '',
  ].join('\n');
  const migration = (dependencies, operations, extra = '') => `from django.db import migrations, models\n\n\nclass Migration(migrations.Migration):\n${extra}    dependencies = ${dependencies}\n    operations = [${operations}]\n`;
  const create = 'migrations.CreateModel(name="Person", fields=[("id", models.BigAutoField(primary_key=True)), ("email", models.CharField(max_length=100))])';
  const nick = 'migrations.AddField("person", "nick", models.CharField(max_length=20, null=True))';
  const login = 'migrations.AddField("person", "username", models.CharField(max_length=20, null=True))';
  // 0001_initial, 0002_nick and 0003_email_login are squashed into 0001_squashed_0003_email_login;
  // by file name the migration before 0004_username_login would be the replaced 0003_email_login.
  const root = makeProject({
    'django/manage.py': 'import os, sys\nos.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.test")\nfrom django.core.management import execute_from_command_line\nexecute_from_command_line(sys.argv)\n',
    'django/config/__init__.py': '',
    'django/config/settings/__init__.py': '',
    'django/config/settings/test.py': testSettings,
    'django/apps/__init__.py': '',
    'django/apps/account/__init__.py': '',
    'django/apps/account/apps.py': 'from django.apps import AppConfig\n\n\nclass AccountConfig(AppConfig):\n    name = "apps.account"\n    label = "account"\n',
    'django/apps/account/models.py': 'from django.db import models\n\n\nclass Person(models.Model):\n    email = models.CharField(max_length=100)\n    nick = models.CharField(max_length=20, null=True)\n    username = models.CharField(max_length=20, null=True)\n',
    'django/apps/account/migrations/__init__.py': '',
    'django/apps/account/migrations/0001_initial.py': migration('[]', create, '    initial = True\n'),
    'django/apps/account/migrations/0002_nick.py': migration('[("account", "0001_initial")]', nick),
    'django/apps/account/migrations/0003_email_login.py': migration('[("account", "0002_nick")]', 'migrations.AlterField("person", "email", models.CharField(max_length=100, unique=True))'),
    'django/apps/account/migrations/0001_squashed_0003_email_login.py': migration('[]', `${create}, ${nick}, migrations.AlterField("person", "email", models.CharField(max_length=100, unique=True))`, '    initial = True\n    replaces = [("account", "0001_initial"), ("account", "0002_nick"), ("account", "0003_email_login")]\n'),
    'django/apps/account/migrations/0004_username_login.py': migration('[("account", "0001_squashed_0003_email_login")]', login),
  });
  const prefixes = spawnSync(roundtripPython, ['-c', 'import sys; print(sys.prefix); print(sys.base_prefix)'], { encoding: 'utf8' }).stdout.split(/\r?\n/);
  if (prefixes[0] && prefixes[0] !== prefixes[1]) symlinkSync(prefixes[0], path.join(root, 'django', '.venv'));

  const ok = runScript('migration-roundtrip.mjs', ['account', '0004', '--json'], root);
  assert.equal(ok.status, 0, ok.stdout);
  const report = JSON.parse(ok.stdout);
  assert.equal(report.previous, '0001_squashed_0003_email_login');
  assert.deepEqual(report.steps.map((s) => [s.name, s.ok]), [
    ['forward to the latest state', true],
    ['backward: account to 0001_squashed_0003_email_login', true],
    ['check: account 0004_username_login is unapplied', true],
    ['forward again: account to 0004_username_login', true],
  ]);

  // A replaced migration is not a migration to test: the script names the squashed one.
  const replaced = runScript('migration-roundtrip.mjs', ['account', '0003_email_login'], root);
  assert.equal(replaced.status, 2);
  assert.match(replaced.stdout, /0003_email_login is replaced by 0001_squashed_0003_email_login \(replaces\): test that one/);
});

// --- 0.21.5: permissions (X44, Q50) -------------------------------------------------------------

test('permission-probe runs the four probes and reads the marker files (Q50)', { skip: isWindows ? 'fake claude is a shell script' : false }, () => {
  // A fake claude that always runs the command it is asked to run (as if everything were allowed).
  const bin = mkdtempSync(path.join(tmpdir(), 'fmc-fake-claude-'));
  writeFileSync(
    path.join(bin, 'claude'),
    `#!${process.execPath}\nconst { execSync } = require('node:child_process');\nconst a = process.argv.slice(2);\nif (a[0] === '--version') { console.log('9.9.9 (Claude Code)'); process.exit(0); }\nconst prompt = a[a.indexOf('-p') + 1];\nexecSync(prompt.split('DONE: ')[1]);\nconsole.log('{"result":"DONE"}');\n`,
    { mode: 0o755 },
  );
  const result = spawnSync(process.execPath, [path.join(scripts, 'permission-probe.mjs'), '--json'], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` } });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const report = JSON.parse(result.stdout);
  assert.deepEqual(report.results.map((r) => [r.id, r.ran]), [['A', true], ['B', true], ['C', true], ['D', true]]);
  const text = spawnSync(process.execPath, [path.join(scripts, 'permission-probe.mjs')], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` } }).stdout;
  assert.match(text, /C RAN +control: no rule, no hook {2}<- unexpected/);
});

test('sync-standards adds the missing allow rules of the workflow and keeps the project ones (X44)', () => {
  const root = makeProject({ '.claude/settings.json': JSON.stringify({ permissions: { allow: ['Bash(make docs)'], deny: [] } }) });
  const report = JSON.parse(runScript('sync-standards.mjs', ['--json'], root).stdout);
  assert.ok(report.missingAllow.includes('Bash(*python* *manage.py test*)'));
  runScript('sync-standards.mjs', ['--apply'], root);
  const settings = JSON.parse(readFileSync(path.join(root, '.claude', 'settings.json'), 'utf8'));
  assert.equal(settings.permissions.allow[0], 'Bash(make docs)');
  assert.ok(settings.permissions.allow.includes('PowerShell(git commit *)'));
  assert.ok(settings.permissions.deny.includes('Read(**/.env)'));
  assert.equal(JSON.parse(runScript('sync-standards.mjs', ['--json'], root).stdout).missingAllow.length, 0);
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

test('status does not count "nessuno" as a hold (C23)', () => {
  const root = makeProject({ 'HANDOFF.md': '# Stato del lavoro\n\n## In attesa\nFermi decisi dall\'utente.\n- nessuno\n\n## In corso\n' });
  assert.deepEqual(JSON.parse(runScript('status.mjs', ['--no-ci', '--json'], root).stdout).holds, []);
});

// --- 0.21.7: points B-18, B-19 of bartolomeo ------------------------------------------------------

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

test('branch-close-check needs fmc-check --postgres green on the branch when PROGETTO.md declares PostgreSQL (B-18)', () => {
  const root = makeProject({ 'HANDOFF.md': '# Stato del lavoro\n\n## In corso\n', 'PROGETTO.md': '# Progetto\n\n- PostgreSQL in produzione: 17\n' });
  const base = gitIn(root, 'rev-parse', '--abbrev-ref', 'HEAD').stdout.trim();
  gitIn(root, 'checkout', '-q', '-b', 'std/3-dati');
  write(root, 'django/a.py', 'a = 1\n');
  gitIn(root, 'add', 'django/a.py');
  gitIn(root, 'commit', '-q', '-m', 'phase');
  const phase = gitIn(root, 'rev-parse', 'HEAD').stdout.trim();
  write(root, 'HANDOFF.md', `# Stato del lavoro\n\n## In corso\n- Ultima verifica: ${base} ${phase} 2026-12-17 PULITO\n- \`std/3-dati\`: \`${phase.slice(0, 7)}\`, verifica PULITO\n`);
  gitIn(root, 'add', 'HANDOFF.md');
  gitIn(root, 'commit', '-q', '-m', 'close');
  // fmc-check writes its record inside the git folder, where git never sees it.
  const recordFile = path.join(root, '.git', 'fmc-check-last.json');
  const record = (fields) => writeFileSync(recordFile, JSON.stringify({ commit: phase, dirty: false, failed: [], postgres: 'PASS', ...fields }));
  const check = () => runScript('branch-close-check.mjs', [base, 'std/3-dati', '--json'], root);
  const pg = (result) => JSON.parse(result.stdout).checks.find((c) => c.what === 'fmc-check --postgres green on the branch');

  assert.match(pg(check()).detail, /no fmc-check record/);
  record({ postgres: 'NOT RUN' });
  assert.equal(check().status, 1);
  assert.match(pg(check()).detail, /without PostgreSQL \(NOT RUN\)/);
  record({ failed: ['Django tests (PostgreSQL)'], postgres: 'FAIL' });
  assert.match(pg(check()).detail, /failed: Django tests \(PostgreSQL\)/);
  record({ commit: '0000000000000000000000000000000000000000' });
  assert.match(pg(check()).detail, /not on std\/3-dati/);
  record({});
  const ok = check();
  assert.equal(ok.status, 0, ok.stdout);
  assert.equal(pg(ok).ok, true);
  // Without PostgreSQL in production the check is not asked.
  write(root, 'PROGETTO.md', '# Progetto\n');
  gitIn(root, 'commit', '-q', '-am', 'sqlite only');
  rmSync(recordFile);
  assert.equal(pg(check()), undefined);
});

test('fmc-check records its outcome and reminds --postgres when PROGETTO.md declares PostgreSQL (B-18)', () => {
  const root = makeProject({ 'django/manage.py': '', 'PROGETTO.md': '- PostgreSQL in produzione: 17\n' });
  const result = spawnSync(process.execPath, [path.join(scripts, 'fmc-check.mjs'), '--only', 'backend', '--no-rules', '--no-audit', '--no-production', '--serial'], { cwd: root, encoding: 'utf8' });
  assert.match(result.stdout, /NOTE PostgreSQL in production \(PROGETTO\.md\) but --postgres not given/);
  const record = JSON.parse(readFileSync(path.join(root, '.git', 'fmc-check-last.json'), 'utf8'));
  assert.equal(record.postgres, 'NOT RUN');
  // Never a change for git.
  assert.equal(gitIn(root, 'status', '--porcelain').stdout, '');
  assert.equal(record.commit, gitIn(root, 'rev-parse', 'HEAD').stdout.trim());
});

// --- 0.23.0: long comments (X49) and the PDF of the code documentation (X48) ---------------------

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

const fakeManagePy = (tables) =>
  `import json\nprint("12 objects imported automatically")\nprint("FMC-TABLES-JSON " + json.dumps(${JSON.stringify(JSON.stringify(tables))} and json.loads(${JSON.stringify(JSON.stringify(tables))})))\n`;

test('code-docs builds the documentation from docs/codice/ and the db comments, never inside the project (G16, X48)', () => {
  const tables = [
    { app: 'shop', table: 'shop_customer', comment: 'Customers of the shop', fields: [
      { name: 'id', column: 'id', type: 'BigAutoField', null: false, comment: '', auto: true, related: '' },
      { name: 'name', column: 'name', type: 'CharField', null: false, comment: 'Name on the invoices', auto: false, related: '' },
      { name: 'vat', column: 'vat', type: 'CharField', null: true, comment: '', auto: false, related: '' },
    ] },
    { app: 'shop', table: 'shop_order', comment: '', fields: [
      { name: 'customer', column: 'customer_id', type: 'ForeignKey', null: false, comment: 'Who ordered', auto: false, related: 'shop_customer' },
    ] },
  ];
  const root = makeProject({
    'PROGETTO.md': '# Shop demo: fatti e deroghe\n',
    'docs/codice/02-clienti.md': '# Clienti\n\n1. primo\n2. secondo\n',
    'docs/codice/01-architettura.md': '# Architettura\n\nIl backend usa **D15** e `common/viewsets.py`.\n\n## Viste\n\n- basi\n  - pubblica\n- permessi\n\n| Base | Permesso |\n|---|---|\n| pubblica | `PublicReadOnly` |\n\n```\nclass X: <pass>\n```\n',
    'django/manage.py': fakeManagePy(tables),
  });
  const outDir = mkdtempSync(path.join(tmpdir(), 'fmc-docs-out-'));
  const html = path.join(outDir, 'docs.html');
  const res = runScript('code-docs.mjs', ['--html', html, '--json', '--tag', 'release-2026-12-19-1400'], root, { FMC_TEST_PYTHON: '' });
  assert.equal(res.status, 0, res.stdout + res.stderr);
  const report = JSON.parse(res.stdout);
  assert.deepEqual(report.chapters, ['docs/codice/01-architettura.md', 'docs/codice/02-clienti.md']);
  assert.equal(report.tables, 2);
  // The automatic primary key needs no description.
  assert.deepEqual(report.missingComments, ['shop_customer.vat', 'shop_order']);
  const page = readFileSync(html, 'utf8');
  assert.match(page, /<h1>Shop demo<\/h1>/);
  assert.match(page, /Rilascio release-2026-12-19-1400/);
  assert.ok(page.indexOf('id="c1-architettura"') < page.indexOf('id="c2-clienti"'), 'chapters in file-name order');
  assert.match(page, /<li class="l2"><a href="#c1-viste">Viste<\/a><\/li>/);
  assert.match(page, /<strong>D15<\/strong>/);
  assert.match(page, /<ul><li>basi<ul><li>pubblica<\/li><\/ul><\/li><li>permessi<\/li><\/ul>/);
  assert.match(page, /<ol><li>primo<\/li><li>secondo<\/li><\/ol>/);
  assert.match(page, /<td><code>PublicReadOnly<\/code><\/td>/);
  assert.match(page, /class X: &lt;pass&gt;/);
  assert.match(page, /ForeignKey → <code>shop_customer<\/code>/);
  assert.match(page, /Chiave primaria automatica/);

  // Never inside the project; nothing to print without docs/codice/.
  const inside = runScript('code-docs.mjs', ['--html', path.join(root, 'docs', 'x.html')], root);
  assert.equal(inside.status, 2);
  assert.match(inside.stderr, /inside the project folder/);
  assert.equal(runScript('code-docs.mjs', ['--out', path.join(root, 'x.pdf')], root).status, 2);
  const empty = makeProject({});
  const none = runScript('code-docs.mjs', ['--html', html], empty);
  assert.equal(none.status, 1);
  assert.match(none.stderr, /no chapter in docs\/codice/);
});

test('code-docs prints the PDF with Chrome or Edge, with the tables left out when the models cannot be read (X48)', { skip: (() => { try { return !findBrowserForTest(); } catch { return true; } })() && 'no Chrome or Edge on this machine' }, () => {
  const root = makeProject({ 'docs/codice/01-architettura.md': '# Architettura\n\nTesto.\n', 'django/manage.py': 'raise SystemExit("no Django here")\n' });
  const out = path.join(mkdtempSync(path.join(tmpdir(), 'fmc-docs-pdf-')), 'docs.pdf');
  const res = runScript('code-docs.mjs', ['--out', out, '--json'], root);
  assert.equal(res.status, 0, res.stdout + res.stderr);
  const report = JSON.parse(res.stdout);
  assert.equal(report.pdf, out);
  assert.equal(readFileSync(out).subarray(0, 5).toString(), '%PDF-');
  assert.match(report.warnings.join(' '), /chapter of the tables left out/);
});

/**
 * install.sh of the shared Valkey in a temporary folder, with a fake docker that answers like
 * Valkey with the ACL of install.sh (default only PING, sites only under their prefix, no command
 * that lists keys) and logs every call. `leak` makes SCAN answer with a key of another site.
 */
const valkeyInstall = ({ leak = false } = {}) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'fmc-valkey-'));
  for (const f of ['compose.yml', 'install.sh']) copyFileSync(path.resolve(import.meta.dirname, '..', 'templates', 'services', 'valkey', f), path.join(dir, f));
  const bin = path.join(dir, 'bin');
  mkdirSync(bin);
  writeFileSync(path.join(bin, 'docker'), [
    '#!/usr/bin/env bash',
    'echo "$*" >> "$FAKE_LOG"',
    'case "$*" in',
    '  "network inspect app_net") exit 0 ;;',
    '  inspect*) echo valkey/valkey:9.2.2-alpine ;;',
    '  *" ping") echo PONG ;;',
    '  *"get fmc-check") echo "NOPERM User default has no permissions" ;;',
    '  *"--user "*" zadd fmc-check"*) echo "NOPERM No permissions to access a key" ;;',
    '  *"--user "*" zadd "*":fmc-check"*) echo 1 ;;',
    '  *"--user "*" del "*) echo 1 ;;',
    leak ? '  *"--user "*" scan 0") printf "0\\nother:secret\\n" ;;' : '',
    '  *"--user "*" scan "*|*"--user "*" randomkey"|*"--user "*" keys "*|*"--user "*" dbsize") echo "NOPERM User has no permissions to run this command" ;;',
    'esac',
    '',
  ].join('\n'), { mode: 0o755 });
  const log = path.join(dir, 'calls.log');
  const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, FAKE_LOG: log, VALKEY_POLL_SECONDS: '0' };
  const install = () => spawnSync('bash', [path.join(dir, 'install.sh')], { encoding: 'utf8', env });
  return { dir, log, install, sites: path.join(dir, 'sites.env') };
};

/** Commands of a site user in users.acl: only what channels_redis (RedisChannelLayer) runs. */
const valkeySiteCommands = '+ping +hello +select +client|setinfo +client|setname +multi +exec +discard +eval +zadd +zcount +zpopmin +bzpopmin +zrange +zrem +zremrangebyscore +expire +del';

test('valkey install.sh writes one ACL user per site from sites.env and checks the prefixes (P19)', { skip: isWindows && 'server script: bash on Linux' }, () => {
  const { dir, log, install, sites } = valkeyInstall();
  const pw1 = 'a'.repeat(64);
  const pw2 = 'b1'.repeat(20);

  // No sites.env, or readable by others: nothing is started.
  assert.match(install().stderr, /sites\.env is missing/);
  writeFileSync(sites, `# comment\npharmastaff=${pw1}\r\nbartolomeo=${pw2}\n`, { mode: 0o644 });
  chmodSync(sites, 0o644);
  assert.match(install().stderr, /permissions 644/);
  chmodSync(sites, 0o600);

  const first = install();
  assert.equal(first.status, 0, first.stdout + first.stderr);
  const sha = (text) => createHash('sha256').update(text).digest('hex');
  assert.equal(readFileSync(path.join(dir, 'users.acl'), 'utf8'), [
    'user default on nopass resetkeys resetchannels -@all +ping',
    `user pharmastaff on #${sha(pw1)} resetkeys ~pharmastaff:* resetchannels -@all ${valkeySiteCommands}`,
    `user bartolomeo on #${sha(pw2)} resetkeys ~bartolomeo:* resetchannels -@all ${valkeySiteCommands}`,
    '',
  ].join('\n'));
  const calls = readFileSync(log, 'utf8');
  assert.match(calls, /up -d --force-recreate/);
  // The passwords never go on the command line of docker.
  assert.doesNotMatch(calls, new RegExp(pw1));
  assert.match(calls, /-e REDISCLI_AUTH -e VALKEYCLI_AUTH /);
  assert.match(first.stdout, /users: pharmastaff bartolomeo/);

  // Same users again: no recreation.
  writeFileSync(log, '');
  assert.equal(install().status, 0);
  assert.doesNotMatch(readFileSync(log, 'utf8'), /force-recreate/);

  // Invalid lines are refused before anything changes.
  for (const [content, message] of [
    [`Pharma=${pw1}\n`, /invalid site name/],
    [`default=${pw1}\n`, /health check/],
    ['shop=short\n', /shorter than 32/],
    [`shop=${'x'.repeat(31)}-\n`, /only letters and digits/],
    [`shop=${pw1}\nshop=${pw2}\n`, /appears twice/],
    ['# nothing\n', /no site in sites\.env/],
  ]) {
    writeFileSync(sites, content);
    const res = install();
    assert.equal(res.status, 1, content);
    assert.match(res.stderr, message);
  }
});

test('valkey install.sh stops when a site can see the key names of the other sites (P19)', { skip: isWindows && 'server script: bash on Linux' }, () => {
  const { install, sites } = valkeyInstall({ leak: true });
  writeFileSync(sites, `pharmastaff=${'a'.repeat(64)}\n`, { mode: 0o600 });
  chmodSync(sites, 0o600);
  const res = install();
  assert.equal(res.status, 1);
  assert.match(res.stderr, /pharmastaff can run 'scan 0' and see the key names of the other sites/);
});

const valkeyImage = readFileSync(path.resolve(import.meta.dirname, '..', 'templates', 'services', 'valkey', 'compose.yml'), 'utf8').match(/image: (\S+)/)[1];
const valkeyDocker = !isWindows && spawnSync('docker', ['info'], { encoding: 'utf8' }).status === 0;

test('valkey users.acl on a real Valkey: a site sees only its own prefix, also in the key names, and channels_redis works (P19)', { skip: valkeyDocker ? false : 'needs Linux and Docker' }, (t) => {
  // users.acl written by install.sh (fake docker), then loaded by the real Valkey of compose.yml.
  const { dir, install, sites } = valkeyInstall();
  const pw = { alpha: 'a1'.repeat(20), beta: 'b2'.repeat(20) };
  writeFileSync(sites, `alpha=${pw.alpha}\nbeta=${pw.beta}\n`, { mode: 0o600 });
  chmodSync(sites, 0o600);
  assert.equal(install().status, 0);
  const name = `fmc-test-valkey-${process.pid}`;
  const started = spawnSync('docker', ['run', '-d', '--rm', '--name', name, '-p', '127.0.0.1::6379', '-v', `${path.join(dir, 'users.acl')}:/etc/valkey/users.acl:ro`, valkeyImage, 'valkey-server', '--aclfile', '/etc/valkey/users.acl', '--save', '', '--appendonly', 'no'], { encoding: 'utf8' });
  assert.equal(started.status, 0, started.stderr);
  t.after(() => spawnSync('docker', ['rm', '-f', name], { encoding: 'utf8' }));
  // The password reaches valkey-cli through the environment, as in install.sh.
  const as = (site, ...args) => {
    const res = spawnSync('docker', ['exec', '-e', `REDISCLI_AUTH=${pw[site]}`, name, 'valkey-cli', '--no-auth-warning', '--user', site, ...args], { encoding: 'utf8' });
    return (res.stdout + res.stderr).trim();
  };
  let ready = '';
  for (let i = 0; i < 50 && ready !== 'PONG'; i++) {
    ready = as('alpha', 'ping');
    if (ready !== 'PONG') spawnSync('sleep', ['0.2']);
  }
  assert.equal(ready, 'PONG');

  // beta keeps a key in database 0 and one in database 3.
  assert.equal(as('beta', 'zadd', 'beta:room-42', '1', 'x'), '1');
  assert.equal(as('beta', '-n', '3', 'zadd', 'beta:room-43', '1', 'x'), '1');
  assert.equal(as('beta', 'eval', 'return 1', '0'), '1');

  // alpha works under its own prefix...
  assert.equal(as('alpha', 'zadd', 'alpha:room', '1', 'x'), '1');
  assert.equal(as('alpha', '-n', '3', 'zrange', 'alpha:room', '0', '-1'), '');
  // ...and sees nothing of beta: no key, no key name, no count, no script or function, no channel.
  for (const db of ['0', '3']) {
    for (const command of [['scan', '0'], ['scan', '0', 'match', 'beta:*'], ['randomkey'], ['keys', '*'], ['dbsize'], ['info', 'keyspace'], ['memory', 'stats'], ['object', 'encoding', 'beta:room-42'], ['exists', 'beta:room-42'], ['type', 'beta:room-42'], ['zrange', 'beta:room-42', '0', '-1'], ['del', 'beta:room-42'], ['function', 'list'], ['function', 'flush'], ['script', 'exists', 'e0e1f9fabfc9d4800c877a703b823ac0578ff8db'], ['script', 'flush'], ['client', 'list'], ['slowlog', 'get'], ['pubsub', 'channels'], ['subscribe', 'beta:x'], ['acl', 'list'], ['acl', 'users'], ['config', 'get', '*'], ['flushdb'], ['set', 'alpha:x', '1']]) {
      const out = as('alpha', '-n', db, ...command);
      assert.match(out, /NOPERM|no permissions/i, `alpha ran ${command.join(' ')} in database ${db}: ${out}`);
      assert.doesNotMatch(out, /room-4/, command.join(' '));
    }
    // Commands called from a script pass through the same list.
    for (const script of ["return redis.call('scan', '0')", "return redis.call('randomkey')", "return redis.call('zrange', 'beta:room-42', 0, -1)"]) {
      const out = as('alpha', '-n', db, 'eval', script, '0');
      assert.match(out, /ACL failure in script/, `${script}: ${out}`);
      assert.doesNotMatch(out, /room-4/, script);
    }
  }

  // channels_redis (RedisChannelLayer) with the prefix of the site: send, groups, receive. Only
  // with a Python that has channels_redis; outside its prefix Valkey refuses.
  const python = [process.env.FMC_TEST_PYTHON, 'python3', 'python'].filter(Boolean).find((p) => spawnSync(p, ['-c', 'import channels_redis'], { encoding: 'utf8' }).status === 0);
  if (!python) {
    t.diagnostic('channels_redis not installed: channel layer part skipped');
    return;
  }
  const port = spawnSync('docker', ['port', name, '6379/tcp'], { encoding: 'utf8' }).stdout.trim().split(/\r?\n/)[0].split(':').pop();
  const layer = [
    'import asyncio, sys',
    'from channels_redis.core import RedisChannelLayer',
    'async def main():',
    '    layer = RedisChannelLayer(hosts=[sys.argv[1]], prefix=sys.argv[2])',
    '    channel = await layer.new_channel()',
    '    await layer.group_add("room", channel)',
    '    await layer.send(channel, {"type": "chat.message", "n": 1})',
    '    first = await layer.receive(channel)',
    '    await layer.group_send("room", {"type": "chat.message", "n": 2})',
    '    second = await layer.receive(channel)',
    '    await layer.group_discard("room", channel)',
    '    await layer.close_pools()',
    '    print(first["n"], second["n"])',
    'asyncio.run(main())',
  ].join('\n');
  const url = `redis://alpha:${pw.alpha}@127.0.0.1:${port}/2`;
  const ok = spawnSync(python, ['-c', layer, url, 'alpha:'], { encoding: 'utf8' });
  assert.equal(ok.stdout.trim(), '1 2', ok.stderr);
  const other = spawnSync(python, ['-c', layer, url, 'beta:'], { encoding: 'utf8' });
  assert.notEqual(other.status, 0);
  assert.match(other.stderr, /NoPermissionError|NOPERM|No permissions/);
});

// --- 0.24.0: deploy/schedule.yml (P20, X51) ---------------------------------------------------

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

// --- 0.24.0: D62 on SQLite and many-to-many fields in code-docs ----------------------------------

/** A Django project with an app "shop" on SQLite: models.py and the migrations given. */
function commentsProject(models, migrations) {
  const files = {
    'django/manage.py': 'import os, sys\nos.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.test")\nfrom django.core.management import execute_from_command_line\nexecute_from_command_line(sys.argv)\n',
    'django/config/__init__.py': '',
    'django/config/settings/__init__.py': '',
    'django/config/settings/test.py': 'SECRET_KEY = "test-not-a-secret"\nINSTALLED_APPS = ["django.contrib.contenttypes", "apps.shop"]\nDEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"\nDATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": "db.sqlite3"}}\nSILENCED_SYSTEM_CHECKS = ["fields.W163", "models.W046", "fields.W346"]\n',
    'django/apps/__init__.py': '',
    'django/apps/shop/__init__.py': '',
    'django/apps/shop/apps.py': 'from django.apps import AppConfig\n\n\nclass ShopConfig(AppConfig):\n    name = "apps.shop"\n    label = "shop"\n',
    'django/apps/shop/models.py': models,
    'django/apps/shop/migrations/__init__.py': '',
  };
  for (const [name, text] of Object.entries(migrations)) files[`django/apps/shop/migrations/${name}.py`] = text;
  return makeProject(files);
}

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

test('code-docs: a many-to-many field is described by its link table, never a missing db comment (D62, X48)', { skip: djangoPython ? false : 'needs a Python with Django' }, () => {
  const models = [
    'from django.db import models',
    '',
    '',
    'class Tag(models.Model):',
    '    name = models.CharField(max_length=20, db_comment="Name of the tag")',
    '',
    '    class Meta:',
    '        db_table_comment = "Tags of the products"',
    '',
    '',
    'class Shelf(models.Model):',
    '    code = models.CharField(max_length=5, db_comment="Code on the label")',
    '',
    '    class Meta:',
    '        db_table_comment = "Shelves of the shop"',
    '',
    '',
    'class Placement(models.Model):',
    '    product = models.ForeignKey("Product", on_delete=models.CASCADE, db_comment="Product on the shelf")',
    '    shelf = models.ForeignKey(Shelf, on_delete=models.CASCADE, db_comment="Shelf of the product")',
    '',
    '    class Meta:',
    '        db_table_comment = "Which product is on which shelf"',
    '',
    '',
    'class Product(models.Model):',
    '    name = models.CharField(max_length=50, db_comment="Name in the catalogue")',
    '    tags = models.ManyToManyField(Tag)',
    '    shelves = models.ManyToManyField(Shelf, through=Placement)',
    '',
    '    class Meta:',
    '        db_table_comment = "Products of the shop"',
    '',
  ].join('\n');
  const root = commentsProject(models, {});
  write(root, 'docs/codice/01-architettura.md', '# Architettura\n\nTesto.\n');
  // code-docs uses the Python of the project (django/.venv), as on the PC.
  const prefixes = spawnSync(djangoPython, ['-c', 'import sys; print(sys.prefix); print(sys.base_prefix)'], { encoding: 'utf8' }).stdout.split(/\r?\n/);
  if (prefixes[0] && prefixes[0] !== prefixes[1]) symlinkSync(prefixes[0], path.join(root, 'django', '.venv'), isWindows ? 'junction' : undefined);
  const html = path.join(mkdtempSync(path.join(tmpdir(), 'fmc-docs-m2m-')), 'docs.html');
  const res = runScript('code-docs.mjs', ['--html', html, '--json', '--settings', 'config.settings.test'], root, { FMC_TEST_PYTHON: djangoPython });
  assert.equal(res.status, 0, res.stdout + res.stderr);
  const report = JSON.parse(res.stdout);
  assert.deepEqual(report.warnings, []);
  assert.deepEqual(report.missingComments, []);
  const page = readFileSync(html, 'utf8');
  assert.match(page, /Molti-a-molti, tabella di collegamento <code>shop_product_tags<\/code> \(creata da Django\)/);
  assert.match(page, /Molti-a-molti, tabella di collegamento <code>shop_placement<\/code>: Which product is on which shelf/);
});

// --- 0.24.0: comments-only-check.mjs (G08, X53) --------------------------------------------------

/** Commits the given files on top of the project and returns the new commit. */
function commitFiles(root, files, message) {
  for (const [name, text] of Object.entries(files)) {
    if (text === null) rmSync(path.join(root, name), { force: true });
    else write(root, name, text);
  }
  gitIn(root, 'add', '-A');
  gitIn(root, '-c', 'user.email=test@example.com', '-c', 'user.name=test', 'commit', '-q', '-m', message);
  return gitIn(root, 'rev-parse', 'HEAD').stdout.trim();
}
const commentsCheck = (root, a, b, extra = []) => {
  const res = runScript('comments-only-check.mjs', [a, b, '--json', ...extra], root);
  return { status: res.status, report: res.stdout ? JSON.parse(res.stdout) : null, stderr: res.stderr };
};

test('comments-only-check: Python compared on the AST without docstrings (G08, X53)', () => {
  const py = [
    '"""Orders of the shop: a long docstring',
    'on more lines."""',
    'import math',
    '',
    '',
    'def total(rows):',
    '    """Sum of the rows."""',
    '    # loop over the rows',
    '    result = 0',
    '    for row in rows:',
    '        result += row  # add',
    '    return math.floor(result)',
    '',
  ].join('\n');
  const root = makeProject({ 'django/apps/shop/orders.py': py, 'django/apps/shop/old.py': 'x = 1\n', 'docs/codice/01.md': '# A\n' });
  const first = gitIn(root, 'rev-parse', 'HEAD').stdout.trim();
  // Only comments and docstrings: same AST, documentation ignored.
  const comments = commitFiles(root, {
    'django/apps/shop/orders.py': 'import math\n\n\ndef total(rows):\n    # G08: one line\n    result = 0\n    for row in rows:\n        result += row\n    return math.floor(result)\n',
    'docs/codice/01.md': '# A\n\nMore text.\n',
  }, 'comments');
  const same = commentsCheck(root, first, comments);
  assert.equal(same.status, 0, JSON.stringify(same.report));
  assert.deepEqual(same.report.differences, []);
  assert.equal(same.report.python, 1);
  assert.deepEqual(same.report.ignored, ['docs/codice/01.md']);
  // An indentation lost: the return moves into the loop. The AST tells it, a diff without spaces does not.
  const indent = commitFiles(root, { 'django/apps/shop/orders.py': 'import math\n\n\ndef total(rows):\n    result = 0\n    for row in rows:\n        result += row\n        return math.floor(result)\n' }, 'indent');
  const moved = commentsCheck(root, comments, indent);
  assert.equal(moved.status, 1);
  assert.deepEqual(moved.report.differences, [{ file: 'django/apps/shop/orders.py', reason: 'the code changed, not only comments (AST without docstrings differs)' }]);
  // A file that no longer parses, an added and a removed file, a changed file that is not Python.
  const broken = commitFiles(root, {
    'django/apps/shop/orders.py': 'import math\n\n\ndef total(rows):\nresult = 0\n',
    'django/apps/shop/new.py': 'y = 2\n',
    'django/apps/shop/old.py': null,
    'deploy/schedule.yml': 'tasks: []\n',
  }, 'broken');
  const many = commentsCheck(root, indent, broken);
  assert.equal(many.status, 1);
  const reasons = Object.fromEntries(many.report.differences.map((d) => [d.file, d.reason]));
  assert.match(reasons['django/apps/shop/orders.py'], /^not parseable: SyntaxError: .* \(line 5\)$/);
  assert.equal(reasons['django/apps/shop/new.py'], 'added');
  assert.equal(reasons['django/apps/shop/old.py'], 'removed');
  assert.match(reasons['deploy/schedule.yml'], /neither Python nor frontend/);
  // Wrong commits: usage error.
  assert.equal(commentsCheck(root, 'nope', broken).status, 2);
  assert.equal(runScript('comments-only-check.mjs', [first], root).status, 2);
});

test('comments-only-check: frontend compared on the production build at both commits, ignoring hashes and source maps, in worktrees (G08, X53)', () => {
  // A fake Angular build: comments stripped, file names with a new hash at every build, a source map.
  const buildMjs = [
    "import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';",
    "import path from 'node:path';",
    "const out = process.argv.find((a) => a.startsWith('--output-path=')).split('=')[1];",
    "if (!process.argv.includes('--configuration') || !process.argv.includes('production')) process.exit(3);",
    "const code = readFileSync('src/app.ts', 'utf8').replace(/\\/\\*[\\s\\S]*?\\*\\//g, '').replace(/\\/\\/.*$/gm, '').split('\\n').map((l) => l.trim()).filter(Boolean).join(';');",
    "const hash = Math.random().toString(36).slice(2, 10).toUpperCase().padEnd(8, 'X');",
    "mkdirSync(path.join(out, 'browser'), { recursive: true });",
    "writeFileSync(path.join(out, 'browser', `main-${hash}.js`), `${code}\\n//# sourceMappingURL=main-${hash}.js.map\\n`);",
    "writeFileSync(path.join(out, 'browser', `main-${hash}.js.map`), String(Math.random()));",
    "writeFileSync(path.join(out, 'browser', 'index.html'), `<script src=\"main-${hash}.js\"></script>\\n`);",
    '',
  ].join('\n');
  const root = makeProject({
    'angular/package.json': JSON.stringify({ name: 'demo', private: true, scripts: { build: 'node build.mjs' } }),
    'angular/build.mjs': buildMjs,
    'angular/src/app.ts': 'export const a = 1;\nexport const b = 2;\n',
  });
  const first = gitIn(root, 'rev-parse', 'HEAD').stdout.trim();
  const comments = commitFiles(root, { 'angular/src/app.ts': '// G08: one line\nexport const a = 1; /* note */\nexport const b = 2;\n' }, 'comments');
  const same = commentsCheck(root, first, comments);
  assert.equal(same.status, 0, JSON.stringify(same) );
  assert.equal(same.report.frontend, true);
  assert.deepEqual(same.report.differences, []);
  // Two lines joined by the removal of a comment: the compiled code changes.
  const joined = commitFiles(root, { 'angular/src/app.ts': 'export const a = 1 + 2;\n' }, 'joined');
  const diff = commentsCheck(root, comments, joined);
  assert.equal(diff.status, 1);
  assert.deepEqual(diff.report.differences, [{ file: 'build: browser/main-HASH.js', reason: 'compiled file differs' }]);
  // The working folder of the project is never touched: no worktree left, nothing to commit.
  assert.equal(gitIn(root, 'worktree', 'list').stdout.trim().split('\n').length, 1);
  assert.equal(gitIn(root, 'status', '--porcelain').stdout, '');
  assert.equal(existsSync(path.join(root, 'angular', 'dist')), false);
  // A build that fails at one commit: exit 2.
  const failing = commitFiles(root, { 'angular/build.mjs': 'process.exit(1);\n' }, 'failing');
  const res = commentsCheck(root, joined, failing);
  assert.equal(res.status, 2);
  assert.match(res.report.error, /the production build failed at/);
});

test('comments-only-check: for a compiled CSS that differs, the rules added and removed (G08, X53)', () => {
  // A fake Tailwind: it reads the comments too, so a comment with "dropdown" adds the CSS of DaisyUI.
  const buildMjs = [
    "import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';",
    "import path from 'node:path';",
    "const out = process.argv.find((a) => a.startsWith('--output-path=')).split('=')[1];",
    "const source = readFileSync('src/app.html', 'utf8');",
    "const css = ['/* tailwind */', '.btn{color:red}', '@media (min-width:640px){.sm\\\\:flex{display:flex}}'];",
    "if (/dropdown/.test(source)) css.push('.dropdown{position:relative;display:inline-block}', '@media (hover:hover){.dropdown:hover .dropdown-content{visibility:visible}}');",
    "if (/progress/.test(source)) css.push('.progress{appearance:none;overflow:hidden}');",
    "const hash = Math.random().toString(36).slice(2, 10).toUpperCase().padEnd(8, 'X');",
    "mkdirSync(path.join(out, 'browser'), { recursive: true });",
    "writeFileSync(path.join(out, 'browser', `styles-${hash}.css`), css.join('\\n'));",
    '',
  ].join('\n');
  const root = makeProject({
    'angular/package.json': JSON.stringify({ name: 'demo', private: true, scripts: { build: 'node build.mjs' } }),
    'angular/build.mjs': buildMjs,
    'angular/src/app.html': '<!-- the progress bar of the upload -->\n<button class="btn">Ok</button>\n',
  });
  const first = gitIn(root, 'rev-parse', 'HEAD').stdout.trim();
  const comments = commitFiles(root, { 'angular/src/app.html': '<!-- opens the dropdown of the menu -->\n<button class="btn">Ok</button>\n' }, 'comments');
  const res = commentsCheck(root, first, comments);
  assert.equal(res.status, 1, JSON.stringify(res));
  assert.deepEqual(res.report.differences, [{
    file: 'build: browser/styles-HASH.css',
    reason: 'compiled file differs',
    cssAdded: ['.dropdown{position:relative;display:inline-block}', '@media (hover:hover) .dropdown:hover .dropdown-content{visibility:visible}'],
    cssRemoved: ['.progress{appearance:none;overflow:hidden}'],
  }]);
  const text = runScript('comments-only-check.mjs', [first, comments], root).stdout;
  assert.match(text, /build: browser\/styles-HASH\.css: compiled file differs\n {6}\+ \.dropdown\{position:relative;display:inline-block\}\n {6}\+ @media \(hover:hover\) \.dropdown:hover/);
  assert.match(text, /\n {6}- \.progress\{appearance:none;overflow:hidden\}\n/);
});
