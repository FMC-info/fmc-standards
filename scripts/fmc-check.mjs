// All the checks of an FMC project in one run, with a short report (Strumenti X04).
// It replaces fmc:tester when the job is only to run the checks: Claude reads one line per
// check and the essential error lines, never whole logs. Writing missing tests stays with the agent.
//
// Usage (from the project root): node fmc-check.mjs [--only backend|frontend] [--no-build] [--no-rules] [--json]
// Exit codes: 0 everything passed, 1 something failed, 2 nothing could run (no django/ nor angular/).

import { existsSync } from 'node:fs';
import path from 'node:path';
import { findPython, isWindows, projectSettings, readJson, run, tail, venvExecutable } from './lib.mjs';

const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : '';
const json = args.includes('--json');
const root = process.cwd();
const django = path.join(root, 'django');
const angular = path.join(root, 'angular');
const settings = projectSettings(root);
const npm = isWindows ? 'npm.cmd' : 'npm';

/** One check: where it runs, the command, and how to read a one-line summary from its output. */
function backendSteps() {
  if (!existsSync(path.join(django, 'manage.py'))) return [];
  const python = findPython(root);
  const ruff = venvExecutable(root, 'ruff') || 'ruff';
  const env = { ...process.env, ...(settings.djangoTestEnv || {}) };
  return [
    { name: 'ruff check', cwd: django, cmd: ruff, args: ['check', '.'], summary: /All checks passed!|Found \d+ errors?.*/ },
    { name: 'ruff format', cwd: django, cmd: ruff, args: ['format', '--check', '.'], summary: /\d+ files? (already formatted|would be reformatted).*/ },
    { name: 'migrations', cwd: django, cmd: python, args: ['manage.py', 'makemigrations', '--check', '--dry-run'], env, summary: /No changes detected|Migrations for .*/ },
    { name: 'Django tests', cwd: django, cmd: python, args: ['manage.py', 'test', '--noinput'], env, summary: /Ran \d+ tests? in [\d.]+s/, result: /^(OK.*|FAILED.*)$/m },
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
  return steps;
}

function rulesStep() {
  const copy = path.join(root, '.claude', 'standards', 'check-rules.mjs');
  const script = existsSync(copy) ? copy : path.join(import.meta.dirname, 'check-rules.mjs');
  return [{ name: 'check-rules', cwd: root, cmd: process.execPath, args: [script, '--all'], summary: /check-rules: .*/ }];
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
const projectSteps = [...(only === 'frontend' ? [] : backendSteps()), ...(only === 'backend' ? [] : frontendSteps())];
const steps = [...projectSteps, ...(only || args.includes('--no-rules') ? [] : rulesStep())];
if (!projectSteps.length) {
  process.stdout.write('fmc-check: no django/manage.py and no angular/package.json here: run it from the project root.\n');
  process.exit(2);
}

const results = [];
for (const step of steps) {
  if (step.skip) {
    results.push({ name: step.name, status: 'SKIP', summary: step.skip });
    continue;
  }
  const started = Date.now();
  const res = run(step.cmd, step.args, { cwd: step.cwd, env: step.env || process.env });
  const seconds = Math.round((Date.now() - started) / 1000);
  if (res.missing) {
    results.push({ name: step.name, status: 'SKIP', summary: `${step.cmd} not found`, seconds });
    continue;
  }
  const found = [step.summary, step.result].filter(Boolean).map((re) => res.output.match(re)?.[0]?.trim()).filter(Boolean);
  results.push({
    name: step.name,
    status: res.ok ? 'PASS' : 'FAIL',
    summary: found.join(' - ') || (res.ok ? 'ok' : `exit code ${res.status}`),
    seconds,
    details: res.ok ? undefined : essentials(res.output),
  });
}

const failed = results.filter((r) => r.status === 'FAIL');
if (json) {
  process.stdout.write(JSON.stringify({ passed: !failed.length, results }, null, 2) + '\n');
} else {
  for (const r of results) process.stdout.write(`${r.status.padEnd(4)} ${r.name}: ${r.summary}${r.seconds !== undefined ? ` (${r.seconds}s)` : ''}\n`);
  for (const r of failed) process.stdout.write(`\n--- ${r.name} ---\n${tail(r.details, 30)}\n`);
  process.stdout.write(`\nfmc-check: ${results.length - failed.length - results.filter((r) => r.status === 'SKIP').length} passed, ${failed.length} failed, ${results.filter((r) => r.status === 'SKIP').length} skipped\n`);
}
process.exit(failed.length ? 1 : 0);
