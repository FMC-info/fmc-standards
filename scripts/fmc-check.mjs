// All the checks of an FMC project in one run, with a short report (Strumenti X04).
// It replaces fmc:tester when the job is only to run the checks: Claude reads one line per
// check and the essential error lines, never whole logs. Writing missing tests stays with the agent.
//
// Backend, frontend and the project-wide checks run at the same time, each lane in its own order
// (X15); the report keeps the same order as before. --serial runs everything one after the other.
// The dependency audits (X14) need the network: without it, or without pip-audit, they are skipped.
// check-production (X18) runs once the project has django/Dockerfile, that is once it goes to production.
// --postgres (X23) runs the Django tests a second time on a throwaway PostgreSQL container, the
// major version of production ("- PostgreSQL in produzione: N" in PROGETTO.md, D57), when Docker is
// there: the same check as the backend-postgres job of the CI, before the push.
//
// Usage (from the project root):
//   node fmc-check.mjs [--only backend|frontend] [--postgres] [--no-build] [--no-rules] [--no-production] [--no-audit] [--serial] [--json]
// Exit codes: 0 everything passed, 1 something failed, 2 nothing could run (no django/ nor angular/).

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fmcCheckRecordPath, postgresEnv, postgresInProduction, startTempPostgres, stopTempPostgres } from './postgres-temp.mjs';
import { djangoTestRun, findPython, flushStdout, NO_DJANGO_TESTS, NO_DJANGO_TESTS_MESSAGE, isWindows, projectSettings, readJson, run, runAsync, tail, venvExecutable } from './lib.mjs';

const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : '';
const json = args.includes('--json');
const root = process.cwd();
const django = path.join(root, 'django');
const angular = path.join(root, 'angular');
const settings = projectSettings(root);
const npm = isWindows ? 'npm.cmd' : 'npm';
const audit = !args.includes('--no-audit');

// Audits: a vulnerability found fails the check, a tool or network problem only skips it.

/**
 * Vulnerabilities accepted on purpose (.claude/fmc.json auditIgnore, decision in PROGETTO.md): an ID,
 * or { "id", "reason", "until": "YYYY-MM-DD" } (B-12). An entry past its date fails the audit: the
 * vulnerability is no longer accepted until someone decides again.
 */
const auditIgnore = (settings.auditIgnore || []).map((entry) => (typeof entry === 'string' ? { id: entry } : entry)).filter((entry) => entry && entry.id);
const today = new Date().toISOString().slice(0, 10);

function pipAuditOutcome(res) {
  let report;
  try {
    report = JSON.parse(res.stdout);
  } catch {
    return { status: 'SKIP', summary: 'audit not available (network or pip-audit error)' };
  }
  const expired = auditIgnore.filter((entry) => entry.until && String(entry.until) < today);
  const accepted = new Set(auditIgnore.filter((entry) => !expired.includes(entry)).map((entry) => entry.id));
  const seen = new Set();
  const open = [];
  for (const dependency of report.dependencies || []) {
    for (const vuln of dependency.vulns || []) {
      const ids = [vuln.id, ...(vuln.aliases || [])];
      ids.forEach((id) => seen.add(id));
      if (!ids.some((id) => accepted.has(id))) open.push(`${dependency.name} ${dependency.version}: ${vuln.id}`);
    }
  }
  // An accepted ID that the report no longer has: the package was updated, the entry can go.
  const stale = auditIgnore.filter((entry) => !seen.has(entry.id)).map((entry) => entry.id);
  const notes = [
    ...expired.map((entry) => `auditIgnore ${entry.id} expired on ${entry.until}${entry.reason ? ` (${entry.reason})` : ''}: decide again or fix it`),
    ...(stale.length ? [`auditIgnore no longer needed, remove: ${stale.join(', ')}`] : []),
  ];
  if (open.length) {
    const packages = new Set(open.map((line) => line.split(' ')[0])).size;
    return { status: 'FAIL', summary: [`Found ${open.length} known vulnerabilities in ${packages} packages: ${open.slice(0, 3).join('; ')}`, ...notes].join('. ') };
  }
  const summary = accepted.size ? `No known vulnerabilities found (${accepted.size} accepted in auditIgnore)` : 'No known vulnerabilities found';
  return { status: 'PASS', summary: [summary, ...notes].join('. ') };
}
function npmAuditOutcome(res) {
  if (res.ok) return { status: 'PASS', summary: res.output.match(/found 0 vulnerabilities/i)?.[0] || 'no high or critical vulnerabilities' };
  const found = res.output.match(/\d+ (?:\w+ severity )?vulnerabilit\w+.*$/im);
  if (found && /high|critical/i.test(res.output)) return { status: 'FAIL', summary: found[0].trim() };
  return { status: 'SKIP', summary: 'audit not available (network, lockfile or npm error)' };
}

// --- X23: Django tests on a throwaway PostgreSQL ------------------------------------------------
let postgres = null; // { id } of the running container, or { skip: reason }
const startPostgres = () => startTempPostgres(root);
const stopPostgres = () => stopTempPostgres(postgres);

function postgresStep(python, testSettings, env) {
  if (!postgres) return [];
  const name = 'Django tests (PostgreSQL)';
  if (postgres.skip) return [{ name, cwd: django, skip: postgres.skip }];
  return [
    {
      name,
      cwd: django,
      cmd: python,
      args: ['manage.py', 'test', '--noinput', ...testSettings],
      // Read by config/settings/test.py only (D55): the real .env is never involved.
      env: { ...env, ...postgresEnv(postgres) },
      summary: /Ran \d+ tests? in [\d.]+s/,
      result: /^(OK.*|FAILED.*)$/m,
      failWhen: [NO_DJANGO_TESTS, NO_DJANGO_TESTS_MESSAGE],
      label: postgres.image,
    },
  ];
}

const ADVISORY_RUFF = ['C901', 'PLR0915', 'ANN001', 'ANN201'];

/** The advisory ruff run never fails the check: it says how many findings there are, per code. */
function ruffAdvisoryOutcome(res) {
  let findings;
  try {
    findings = JSON.parse(res.stdout || '[]');
  } catch {
    return { status: 'SKIP', summary: 'ruff output not readable (an older ruff?)' };
  }
  const counts = {};
  for (const f of findings) counts[f.code] = (counts[f.code] || 0) + 1;
  const parts = ADVISORY_RUFF.filter((code) => counts[code]).map((code) => `${code} ${counts[code]}`);
  return { status: 'PASS', summary: parts.length ? `${findings.length} to look at, not blocking (${parts.join(', ')}; Q31)` : 'nothing to report (Q31)' };
}

/** One check: where it runs, the command, and how to read a one-line summary from its output. */
function backendSteps() {
  if (!existsSync(path.join(django, 'manage.py'))) return [];
  const python = findPython(root);
  const ruff = venvExecutable(root, 'ruff') || 'ruff';
  const { args: testSettings, env } = djangoTestRun(root, settings);
  return [
    { name: 'ruff check', cwd: django, cmd: ruff, args: ['check', '.'], summary: /All checks passed!|Found \d+ errors?.*/ },
    { name: 'ruff format', cwd: django, cmd: ruff, args: ['format', '--check', '.'], summary: /\d+ files? (already formatted|would be reformatted).*/ },
    // Q31: readability limits and type hints, only counted. They block once the project adds the
    // codes to "select" in its ruff.toml: then the step above reports them.
    { name: 'ruff (advisory)', cwd: django, cmd: ruff, args: ['check', '.', '--select', ADVISORY_RUFF.join(','), '--output-format', 'json', '--exit-zero'], outcome: ruffAdvisoryOutcome },
    { name: 'migrations', cwd: django, cmd: python, args: ['manage.py', 'makemigrations', '--check', '--dry-run', ...testSettings], env, summary: /No changes detected|Migrations for .*/ },
    { name: 'Django tests', cwd: django, cmd: python, args: ['manage.py', 'test', '--noinput', ...testSettings], env, summary: /Ran \d+ tests? in [\d.]+s/, result: /^(OK.*|FAILED.*)$/m, failWhen: [NO_DJANGO_TESTS, NO_DJANGO_TESTS_MESSAGE] },
    ...postgresStep(python, testSettings, env),
    ...(audit && existsSync(path.join(django, 'requirements.txt'))
      ? [
          {
            name: 'pip-audit',
            cwd: django,
            cmd: venvExecutable(root, 'pip-audit') || 'pip-audit',
            // JSON with every vulnerability: auditIgnore is applied here, so its stale or expired
            // entries can be reported too (B-12).
            args: ['-r', 'requirements.txt', '--progress-spinner', 'off', '-f', 'json'],
            outcome: pipAuditOutcome,
          },
        ]
      : []),
  ];
}

function frontendSteps() {
  if (!existsSync(path.join(angular, 'package.json'))) return [];
  if (!existsSync(path.join(angular, 'node_modules'))) {
    return [{ name: 'Angular', skip: 'angular/node_modules missing: run npm ci in angular/' }];
  }
  const scripts = readJson(path.join(angular, 'package.json'), {}).scripts || {};
  const steps = [];
  if (scripts.lint) steps.push({ name: 'lint', cwd: angular, cmd: npm, args: ['run', 'lint', '--silent'], summary: /All files pass linting\.|\d+ problems?.*/ });
  if (scripts['format:check']) steps.push({ name: 'Prettier', cwd: angular, cmd: npm, args: ['run', 'format:check', '--silent'], summary: /All matched files use Prettier code style!|Code style issues.*/ });
  if (scripts.test) steps.push({ name: 'Angular tests', cwd: angular, cmd: npm, args: ['test', '--silent', '--', '--watch=false'], summary: /Tests\s+\d+.*$/m });
  if (scripts.build && !args.includes('--no-build')) steps.push({ name: 'build', cwd: angular, cmd: npm, args: ['run', 'build', '--silent'], summary: /Application bundle generation (complete|failed).*/ });
  // Only the packages that reach the browser, and only high or critical (X14).
  if (audit) steps.push({ name: 'npm audit', cwd: angular, cmd: npm, args: ['audit', '--omit=dev', '--audit-level=high'], outcome: npmAuditOutcome });
  return steps;
}

function rulesStep() {
  const copy = path.join(root, '.claude', 'standards', 'check-rules.mjs');
  const script = existsSync(copy) ? copy : path.join(import.meta.dirname, 'check-rules.mjs');
  return [{ name: 'check-rules', cwd: root, cmd: process.execPath, args: [script, '--all'], summary: /check-rules: .*/ }];
}

/** Production files and Django's deploy checks (X18), from the project's copy when there is one. */
function productionStep() {
  if (!existsSync(path.join(django, 'Dockerfile'))) return [];
  const copy = path.join(root, '.claude', 'standards', 'check-production.mjs');
  const script = existsSync(copy) ? copy : path.join(import.meta.dirname, 'check-production.mjs');
  return [{ name: 'check-production', cwd: root, cmd: process.execPath, args: [script], summary: /check-production: .*/ }];
}

/** The lines that explain a failure: errors and failed tests first, otherwise the end of the output. */
function essentials(output) {
  const lines = output.split(/\r?\n/);
  // Error words, plus the lines that say where: ruff ("--> file:line", "F401 ..."), ESLint and Python paths.
  const wanted = /error|fail|traceback|assert|exception|✗|×|would reformat|^\s*E\s|^ERROR|problems?|^\s*-->\s|^[A-Z]{1,4}\d{2,4}\s|\S+\.(py|ts|html|css|scss):\d+/i;
  const picked = lines.filter((l) => wanted.test(l) && !/^\s*$/.test(l));
  return (picked.length ? picked.slice(0, 30) : lines.slice(-30)).join('\n');
}

// --silent keeps npm from echoing the script line, which could be mistaken for its output.
if (args.includes('--postgres') && only !== 'frontend' && existsSync(path.join(django, 'manage.py'))) {
  postgres = startPostgres();
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
    stopPostgres();
    process.exit(130);
  });
}
const projectSteps = [...(only === 'frontend' ? [] : backendSteps()), ...(only === 'backend' ? [] : frontendSteps())];
const steps = [...projectSteps, ...(only || args.includes('--no-rules') ? [] : rulesStep()), ...(only || args.includes('--no-production') ? [] : productionStep())];
if (!projectSteps.length) {
  process.stdout.write('fmc-check: no django/manage.py and no angular/package.json here: run it from the project root.\n');
  process.exit(2);
}

async function runStep(step) {
  if (step.skip) return { name: step.name, status: 'SKIP', summary: step.skip };
  const started = Date.now();
  const res = await runAsync(step.cmd, step.args, { cwd: step.cwd, env: step.env || process.env });
  const seconds = Math.round((Date.now() - started) / 1000);
  if (res.missing) return { name: step.name, status: 'SKIP', summary: `${step.cmd} not found`, seconds };
  if (step.outcome) {
    const outcome = step.outcome(res);
    return { name: step.name, ...outcome, seconds, details: outcome.status === 'FAIL' ? essentials(res.output) : undefined };
  }
  // An exit code 0 that still means failure (Django with zero tests).
  if (step.failWhen && step.failWhen[0].test(res.output)) {
    return { name: step.name, status: 'FAIL', summary: step.failWhen[1], seconds, details: essentials(res.output) };
  }
  const found = [step.summary, step.result].filter(Boolean).map((re) => res.output.match(re)?.[0]?.trim()).filter(Boolean);
  if (step.label) found.push(step.label);
  return {
    name: step.name,
    status: res.ok ? 'PASS' : 'FAIL',
    summary: found.join(' - ') || (res.ok ? 'ok' : `exit code ${res.status}`),
    seconds,
    details: res.ok ? undefined : essentials(res.output),
  };
}

/** The steps of one lane, one after the other (they may share files or the database). */
async function runLane(lane) {
  const out = [];
  for (const step of lane) out.push(await runStep(step));
  return out;
}

// Lanes: backend, frontend, project-wide checks. Each lane keeps its order; the lanes run together.
const lanes = args.includes('--serial') ? [steps] : [steps.filter((s) => s.cwd === django), steps.filter((s) => s.cwd === angular), steps.filter((s) => s.cwd !== django && s.cwd !== angular)];
// Report in the order of `steps`, whatever lane finished first (step names are unique).
const order = (r) => steps.findIndex((s) => s.name === r.name);
const results = (await Promise.all(lanes.map(runLane))).flat().sort((a, b) => order(a) - order(b));

stopPostgres();
const failed = results.filter((r) => r.status === 'FAIL');

// Q26: a project with PostgreSQL in production closes a branch only with the Django tests green on
// PostgreSQL too. The outcome of this run goes in .git/fmc-check-last.json (never a change), where
// branch-close-check.mjs reads it; without --postgres a note says what is missing.
const postgresStepResult = results.find((r) => r.name === 'Django tests (PostgreSQL)');
const postgresState = postgresStepResult ? postgresStepResult.status : 'NOT RUN';
const postgresNote =
  !postgresStepResult && only !== 'frontend' && existsSync(path.join(django, 'manage.py')) && postgresInProduction(root)
    ? 'PostgreSQL in production (PROGETTO.md) but --postgres not given: closing a branch needs fmc-check --postgres green (Q26).'
    : '';
const recordPath = fmcCheckRecordPath(root);
if (recordPath) {
  const head = run('git', ['rev-parse', 'HEAD'], { cwd: root });
  const dirty = run('git', ['status', '--porcelain'], { cwd: root }).stdout.split(/\r?\n/).some(Boolean);
  try {
    writeFileSync(
      recordPath,
      `${JSON.stringify({ time: new Date().toISOString(), commit: head.ok ? head.output.trim() : null, dirty, only: only || 'all', postgres: postgresState, failed: failed.map((r) => r.name) }, null, 2)}\n`,
    );
  } catch {
    // the record is a convenience for branch-close-check: never fail the check for it
  }
}
if (json) {
  process.stdout.write(JSON.stringify({ passed: !failed.length, postgres: postgresState, note: postgresNote || undefined, results }, null, 2) + '\n');
} else {
  for (const r of results) process.stdout.write(`${r.status.padEnd(4)} ${r.name}: ${r.summary}${r.seconds !== undefined ? ` (${r.seconds}s)` : ''}\n`);
  for (const r of failed) process.stdout.write(`\n--- ${r.name} ---\n${tail(r.details, 30)}\n`);
  process.stdout.write(`\nfmc-check: ${results.length - failed.length - results.filter((r) => r.status === 'SKIP').length} passed, ${failed.length} failed, ${results.filter((r) => r.status === 'SKIP').length} skipped\n`);
  if (postgresNote) process.stdout.write(`NOTE ${postgresNote}\n`);
}
await flushStdout();
process.exit(failed.length ? 1 : 0);
