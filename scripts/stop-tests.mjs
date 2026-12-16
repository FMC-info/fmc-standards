// Stop hook (rule H05): when Claude finishes a reply that changed files,
// 1. runs the full ruff check (with fixes) on the changed Python files: unused imports and
//    import order are checked here, once the work is complete, not at every edit;
//    the same for ESLint on the changed Angular files, then check-rules.mjs on the changed files
//    (Italian names, colors, any, ../ imports...);
// 2. runs the whole Django test suite if anything under django/ changed;
// 3. runs the Angular tests if anything under angular/ changed (code or configuration).
// It waits while subagents are still running (their files are half written), never tests the
// same state twice, and does not re-test a reply that is already fixing a failure.

import path from 'node:path';
import { existsSync, statSync } from 'node:fs';
import { runningAgents } from './agents-tracker.mjs';
import { dataDir, djangoTestRun, feedback, NO_DJANGO_TESTS, NO_DJANGO_TESTS_MESSAGE, findPython, hash, isStandardized, isWindows, projectDir, projectSettings, readJson, readPayload, run, runRetry, tail, toPosix, venvExecutable, writeJson } from './lib.mjs';

const payload = readPayload();
if (payload.stop_hook_active) process.exit(0);

const root = projectDir(payload);
if (!isStandardized(root)) process.exit(0);
if (runningAgents(payload.session_id).length) process.exit(0);

const status = run('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: root });
if (!status.ok || !status.stdout.trim()) process.exit(0);

// Porcelain lines are 'XY path': the first column can be a space, so never trim them.
const changed = status.stdout
  .split(/\r?\n/)
  .filter((line) => line.length > 3)
  .map((line) => ({ code: line.slice(0, 2), file: toPosix(line.slice(3).split(' -> ').pop().replace(/^"|"$/g, '')) }))
  .filter(({ file }) => file);

const IGNORED_ANGULAR = /^angular\/(node_modules|dist|\.angular|coverage)\//;
const inDjango = (f) => f.startsWith('django/');
const inAngular = (f) => f.startsWith('angular/') && !IGNORED_ANGULAR.test(f);
const existing = changed.filter(({ code }) => !code.includes('D')).map(({ file }) => file);
const djangoChanged = changed.some(({ file }) => inDjango(file));
const angularChanged = changed.some(({ file }) => inAngular(file));

const failures = [];

// 1. Full ruff check on the changed Python files (fixes first, then what is left).
// Migrations are never touched (D29): a committed one that was only moved shows up as changed,
// and ruff ignores the project's exclude list for files named on the command line unless
// --force-exclude is given.
const pyFiles = existing
  .filter((f) => inDjango(f) && f.endsWith('.py') && !f.split('/').includes('migrations'))
  .map((f) => path.join(root, f));
if (pyFiles.length) {
  const ruff = venvExecutable(root, 'ruff') || 'ruff';
  const cwd = path.join(root, 'django');
  const fix = runRetry(ruff, ['check', '--fix', '--force-exclude', '--quiet', ...pyFiles], { cwd });
  if (!fix.missing) {
    runRetry(ruff, ['format', '--force-exclude', '--quiet', ...pyFiles], { cwd });
    if (!fix.ok && fix.output) failures.push(`ruff:\n${tail(fix.output, 40)}`);
  }
}

// 1a. ESLint on the changed Angular files (fixes first, then what is left): errors block, warnings not.
const lintFiles = existing.filter((f) => /^angular\/src\/.*\.(ts|html)$/.test(f)).map((f) => path.join(root, f));
const eslintBin = path.join(root, 'angular', 'node_modules', '.bin', isWindows ? 'eslint.cmd' : 'eslint');
if (lintFiles.length && existsSync(eslintBin)) {
  const lint = runRetry(eslintBin, ['--fix', ...lintFiles], { cwd: path.join(root, 'angular') });
  if (!lint.ok && !lint.missing && lint.output) failures.push(`eslint:\n${tail(lint.output, 40)}`);
}

// 1b. Fast rule check on the changed files (check-rules.mjs, X02): only errors block. The project's
// copy in .claude/standards/ first, as fmc-check and the CI do: a new check of the plugin applies to a
// project when /fmc:aggiorna-standard copies it, not in the middle of its work.
const projectRules = path.join(root, '.claude', 'standards', 'check-rules.mjs');
const rulesScript = existsSync(projectRules) ? projectRules : path.join(import.meta.dirname, 'check-rules.mjs');
const rules = run(process.execPath, [rulesScript], { cwd: root });
if (!rules.ok && !rules.missing) {
  const errors = rules.stdout.split(/\r?\n/).filter((line) => line.startsWith('ERROR')).join('\n');
  failures.push(`Rule check (check-rules):\n${tail(errors, 40)}`);
}

// Skip the tests if this exact state was already tested successfully (after the fixes above).
const diff = run('git', ['diff', 'HEAD'], { cwd: root }).stdout;
const mtimes = existing.map((f) => {
  try {
    return `${f}:${statSync(path.join(root, f)).mtimeMs}`;
  } catch {
    return f;
  }
});
const signature = hash(diff + mtimes.join('|'));
const stateFile = path.join(dataDir(), `tests-${hash(root).slice(0, 12)}.json`);
if (!failures.length && readJson(stateFile, {}).passed === signature) process.exit(0);

const settings = projectSettings(root);

// 2. Django: the whole suite. Choosing apps by folder missed core/, api/ and cross-app effects.
if (djangoChanged && existsSync(path.join(root, 'django', 'manage.py'))) {
  const { args: testSettings, env } = djangoTestRun(root, settings);
  const result = runRetry(findPython(root), ['manage.py', 'test', '--noinput', ...testSettings], { cwd: path.join(root, 'django'), env });
  if (!result.ok && !result.missing) failures.push(`Django tests:\n${tail(result.output)}`);
  else if (!result.missing && NO_DJANGO_TESTS.test(result.output)) failures.push(`Django tests: ${NO_DJANGO_TESTS_MESSAGE}`);
}

// 3. Angular: code under src/ and the configuration files (angular.json, package.json, tsconfig...).
if (settings.angularTests !== false && angularChanged && existsSync(path.join(root, 'angular', 'node_modules'))) {
  const result = runRetry(isWindows ? 'npm.cmd' : 'npm', ['test', '--', '--watch=false'], { cwd: path.join(root, 'angular') });
  if (!result.ok && !result.missing) failures.push(`Angular tests:\n${tail(result.output)}`);
}

if (failures.length) {
  feedback(`Checks fail after your changes. Fix them before finishing, or tell the user why they fail:\n\n${failures.join('\n\n')}`);
}

writeJson(stateFile, { passed: signature });
process.exit(0);
