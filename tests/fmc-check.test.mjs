// Tests of fmc-check.mjs and the scripts that close a branch (branch-close-check, verify-stamp, wait-ci, commit-prep, migration-roundtrip).
// Run on Linux and Windows by .github/workflows/test.yml; locally: node --test tests/fmc-check.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os, { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { djangoPython, gitIn, goodDockerfile, isWindows, makeProject, modelFile, runScript, scripts, shell, write } from './helpers.mjs';

/** A project whose commands are small fakes, so the test runs anywhere in a few seconds. */
function fakeChecksProject({ djangoFails = false, lintFails = false, noTests = false } = {}) {
  const say = (text, code = 0) => `node say.js "${text}" ${code}`;
  return makeProject({
    // The fake manage.py prints its answers: the model configuration, plus that one exception.
    'django/ruff.toml': `${modelFile('django', 'ruff.toml')}"manage.py" = ["T201"]\n`,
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

test('branch-close-check asks for PostgreSQL only when the branch changes what the database sees (Q26)', () => {
  const root = makeProject({ 'HANDOFF.md': '# Stato del lavoro\n\n## In corso\n', 'PROGETTO.md': '# Progetto\n\n- PostgreSQL in produzione: 19\n' });
  const base = gitIn(root, 'rev-parse', '--abbrev-ref', 'HEAD').stdout.trim();
  gitIn(root, 'checkout', '-q', '-b', 'std/4-testi');
  const commit = (name, content) => {
    write(root, name, content);
    gitIn(root, 'add', name);
    gitIn(root, 'commit', '-q', '-m', name);
    return gitIn(root, 'rev-parse', 'HEAD').stdout.trim();
  };
  const check = () => runScript('branch-close-check.mjs', [base, 'std/4-testi', '--json'], root);
  const pg = (result) => JSON.parse(result.stdout).checks.find((c) => c.what === 'fmc-check --postgres green on the branch');
  const recordFile = path.join(root, '.git', 'fmc-check-last.json');

  // Translations, frontend, documents and tests: PostgreSQL is not asked, even with no record at all.
  commit('angular/src/locale/it/app.xlf', '<xliff/>\n');
  commit('django/locale/it/LC_MESSAGES/django.po', 'msgid ""\n');
  commit('docs/decisioni.md', '# Decisioni\n');
  commit('django/apps/planning/tests/test_views.py', 'a = 1\n');
  commit('django/apps/planning/test_extra.py', 'a = 1\n');
  assert.equal(pg(check()).ok, true);
  assert.match(pg(check()).detail, /not needed/);

  // Backend code: asked.
  const backend = commit('django/apps/planning/services.py', 'a = 1\n');
  assert.equal(pg(check()).ok, false);
  assert.match(pg(check()).detail, /no fmc-check record/);
  writeFileSync(recordFile, JSON.stringify({ commit: backend, dirty: false, failed: [], postgres: 'PASS' }));
  assert.equal(pg(check()).ok, true);

  // A later commit of translations keeps the run; a later backend commit, a migration or a requirement asks again.
  commit('angular/src/locale/it/other.xlf', '<xliff/>\n');
  assert.equal(pg(check()).ok, true);
  commit('django/apps/planning/migrations/0002_more.py', 'a = 1\n');
  assert.equal(pg(check()).ok, false);
  assert.match(pg(check()).detail, /backend changed after the PostgreSQL run on .{7} \(django\/apps\/planning\/migrations\/0002_more\.py\): run fmc-check --postgres again/);
  const migration = gitIn(root, 'rev-parse', 'HEAD').stdout.trim();
  writeFileSync(recordFile, JSON.stringify({ commit: migration, dirty: false, failed: [], postgres: 'PASS' }));
  assert.equal(pg(check()).ok, true);
  commit('django/requirements.txt', 'django==6.1.4\n');
  assert.equal(pg(check()).ok, false);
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
