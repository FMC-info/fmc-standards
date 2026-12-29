// Tests of session-start.mjs, sync-standards.mjs, status.mjs, dev-servers.mjs and the other session scripts.
// Run on Linux and Windows by .github/workflows/test.yml; locally: node --test tests/session.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os, { tmpdir } from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { gitIn, makeProject, runHook, runScript, scripts, shell, write } from './helpers.mjs';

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

/** Runs plugin-version.mjs against a local server that publishes the given version (null = server down). */
async function checkVersion(published, { token = 'good-token', seen = [] } = {}) {
  const { createServer } = await import('node:http');
  const server = createServer((req, res) => {
    seen.push(req.headers.authorization || '');
    // Like GitHub with a private repository: 401 for a wrong token, 404 for one without access.
    if (req.headers.authorization === 'Bearer wrong') return res.writeHead(401).end('{}');
    if (req.headers.authorization !== 'Bearer good-token') return res.writeHead(404).end('{}');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ name: 'fmc', version: published }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  if (published === null) await new Promise((resolve) => server.close(resolve));
  const url = `http://127.0.0.1:${port}/plugin.json`;
  const { spawn } = await import('node:child_process');
  const child = spawn(process.execPath, [path.join(scripts, 'plugin-version.mjs')], {
    env: { ...process.env, CLAUDE_PLUGIN_ROOT: path.dirname(scripts), FMC_VERSION_URL: url, FMC_STANDARDS_TOKEN: token },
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

test('plugin-version reads the version with a login, as from a private repository', async () => {
  const installed = JSON.parse(readFileSync(path.join(path.dirname(scripts), '.claude-plugin', 'plugin.json'), 'utf8')).version;
  const seen = [];
  assert.equal((await checkVersion(installed, { seen })).status, 0);
  assert.deepEqual(seen, ['Bearer good-token']);
  const refused = await checkVersion(installed, { token: 'wrong' });
  assert.equal(refused.status, 2);
  assert.match(refused.out, /refused the login \(401\)/);
  const noAccess = await checkVersion(installed, { token: 'other' });
  assert.equal(noAccess.status, 2);
  assert.match(noAccess.out, /HTTP 404: this login cannot read FMC-info\/fmc-standards/);
});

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
  // The instructions for Claude live in process/ in the plugin and arrive next to the rules.
  assert.equal(readFileSync(path.join(root, '.claude/standards/workflow.md'), 'utf8'), readFileSync(path.join(path.dirname(scripts), 'process', 'workflow.md'), 'utf8'));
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

test('rules/VERSION matches the plugin version', () => {
  const root = path.resolve(scripts, '..');
  const manifest = JSON.parse(readFileSync(path.join(root, '.claude-plugin', 'plugin.json'), 'utf8'));
  assert.equal(readFileSync(path.join(root, 'rules', 'VERSION'), 'utf8').trim(), manifest.version);
});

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

test('status does not count "nessuno" as a hold (C23)', () => {
  const root = makeProject({ 'HANDOFF.md': '# Stato del lavoro\n\n## In attesa\nFermi decisi dall\'utente.\n- nessuno\n\n## In corso\n' });
  assert.deepEqual(JSON.parse(runScript('status.mjs', ['--no-ci', '--json'], root).stdout).holds, []);
});

test('env-check warns when the pinned file of a shared package is not in vendor/ (K04)', () => {
  const root = makeProject({
    'django/requirements.txt': './vendor/fmc_django-0.9.0-py3-none-any.whl\n',
    'angular/package.json': JSON.stringify({ dependencies: { '@fmc/ui': 'file:vendor/fmc-ui-0.9.0.tgz' } }),
    'angular/vendor/fmc-ui-0.9.0.tgz': 'x',
  });
  const items = JSON.parse(spawnSync(process.execPath, [path.join(scripts, 'env-check.mjs'), '--json'], { cwd: root, encoding: 'utf8' }).stdout);
  const vendor = Object.fromEntries(items.filter((i) => i.name.endsWith('/vendor')).map((i) => [i.name, i]));
  assert.equal(vendor['django/vendor'].ok, false);
  assert.equal(vendor['django/vendor'].needed, false);
  assert.match(vendor['django/vendor'].detail, /fmc_django-0\.9\.0-py3-none-any\.whl missing: node \.claude\/standards\/fetch-packages\.mjs/);
  assert.equal(vendor['angular/vendor'].ok, true);
});
