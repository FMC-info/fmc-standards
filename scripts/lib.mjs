// Shared helpers for the fmc hook scripts.
// Hooks receive a JSON payload on stdin and must work on Windows, macOS and Linux.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';

export const isWindows = process.platform === 'win32';

/** Read and parse the hook payload from stdin (empty object if missing or invalid). */
export function readPayload() {
  try {
    const raw = readFileSync(0, 'utf8');
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

/** Project root: Claude Code exports it to hooks; fall back to the payload cwd. */
export function projectDir(payload) {
  return process.env.CLAUDE_PROJECT_DIR || payload.cwd || process.cwd();
}

/** Path with forward slashes, so the same regexes work on every platform. */
export function toPosix(p) {
  return (p || '').replace(/\\/g, '/');
}

/** Run a command without a shell when possible; .cmd/.bat files on Windows need one. */
export function run(command, args, options = {}) {
  const needsShell = isWindows && /\.(cmd|bat)$/i.test(command);
  const quoted = needsShell ? args.map((a) => (/[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a)) : args;
  // Quote the command only when it contains spaces (a full path such as C:\Program Files\...).
  // A bare name like "npm.cmd" must stay unquoted: cmd.exe resolves %~dp0 inside a batch file
  // invoked by a quoted bare name to the current folder, so npm.cmd would look for npm in
  // angular/node_modules instead of the Node.js folder and fail.
  const executable = needsShell && /\s/.test(command) ? `"${command}"` : command;
  const result = spawnSync(executable, quoted, {
    encoding: 'utf8',
    shell: needsShell,
    maxBuffer: 20 * 1024 * 1024,
    ...options,
  });
  return {
    ok: result.status === 0,
    missing: result.error?.code === 'ENOENT',
    status: result.status,
    // Raw stdout, for output whose leading spaces matter (git status --porcelain).
    stdout: result.stdout || '',
    output: `${result.stdout || ''}${result.stderr || ''}`.trim(),
  };
}

/** Like run(), but without blocking: several commands can run at the same time (fmc-check, X15). */
export function runAsync(command, args, options = {}) {
  const needsShell = isWindows && /\.(cmd|bat)$/i.test(command);
  const quoted = needsShell ? args.map((a) => (/[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a)) : args;
  const executable = needsShell && /\s/.test(command) ? `"${command}"` : command;
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let child;
    try {
      child = spawn(executable, quoted, { shell: needsShell, ...options });
    } catch (error) {
      resolve({ ok: false, missing: error.code === 'ENOENT', status: null, stdout: '', output: String(error) });
      return;
    }
    child.stdout?.setEncoding('utf8').on('data', (d) => (stdout += d));
    child.stderr?.setEncoding('utf8').on('data', (d) => (stderr += d));
    child.on('error', (error) => resolve({ ok: false, missing: error.code === 'ENOENT', status: null, stdout, output: `${stdout}${stderr}`.trim() }));
    child.on('close', (status) => resolve({ ok: status === 0, missing: false, status, stdout, output: `${stdout}${stderr}`.trim() }));
  });
}

/** Pause the hook synchronously (hooks are short scripts, there is nothing else to do). */
export function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Like run(), but tries once more after a short pause when Windows reports the file as busy
 * (os error 1224 / 32, EBUSY): an editor or antivirus often holds a file just written.
 */
export function runRetry(command, args, options = {}) {
  const first = run(command, args, options);
  const busy = /os error (1224|32)|EBUSY|being used by another process|user-mapped section/i;
  if (first.ok || first.missing || !busy.test(first.output)) return first;
  sleep(700);
  return run(command, args, options);
}

/** True when the file is inside one of the given folders of the project (no ../ escapes). */
export function isInside(root, file, folders) {
  return folders.some((folder) => {
    const relative = path.relative(path.join(root, folder), file);
    return relative && !relative.startsWith('..') && !path.isAbsolute(relative);
  });
}

/** First path in the list that exists, or null. */
export function firstExisting(candidates) {
  return candidates.find((c) => c && existsSync(c)) || null;
}

/** Candidate virtualenv folders: django/, the project root and the folder that contains it. */
export function venvDirs(root) {
  const django = path.join(root, 'django');
  const parent = path.dirname(root);
  return [django, root, parent].flatMap((dir) => [path.join(dir, '.venv'), path.join(dir, 'venv')]);
}

/** Executable inside the project's virtualenv, or null when there is none. */
export function venvExecutable(root, name) {
  const bin = isWindows ? path.join('Scripts', `${name}.exe`) : path.join('bin', name);
  return firstExisting(venvDirs(root).map((v) => path.join(v, bin)));
}

/** Python interpreter of the project: its virtualenv first, then the system one. */
export function findPython(root) {
  return venvExecutable(root, 'python') || (isWindows ? 'python' : 'python3');
}

/**
 * Optional per-project hook settings in .claude/fmc.json, for example:
 * { "angularTests": true }
 * djangoTestEnv ({ "DB_ENGINE": "" }) is only for projects without config/settings/test.py.
 */
export function projectSettings(root) {
  return readJson(path.join(root, '.claude', 'fmc.json'), {});
}

/**
 * A Django run that found no test exits with 0 ("Ran 0 tests ... NO TESTS RAN"): it is an error, not
 * a pass. Usually the suite was started from the wrong folder without django/ as the label (D55).
 */
export const NO_DJANGO_TESTS = /^Ran 0 tests\b/m;
export const NO_DJANGO_TESTS_MESSAGE =
  'no Django test ran (Ran 0 tests): the suite was not found. Run it from django/, or from the project root with the folder as the label: python <root>/django/manage.py test <root>/django --settings=config.settings.test (D55).';

/**
 * How the Django checks run (D55): with django/config/settings/test.py the suite and the migration
 * check use --settings=config.settings.test and no extra variables; without it, the old
 * djangoTestEnv of .claude/fmc.json is still applied.
 */
export function djangoTestRun(root, settings = projectSettings(root)) {
  const hasTestSettings = existsSync(path.join(root, 'django', 'config', 'settings', 'test.py'));
  return {
    args: hasTestSettings ? ['--settings=config.settings.test'] : [],
    env: hasTestSettings ? { ...process.env } : { ...process.env, ...(settings.djangoTestEnv || {}) },
  };
}

/** Directory for plugin state (kept across plugin updates). */
export function dataDir() {
  const dir = process.env.CLAUDE_PLUGIN_DATA || path.join(process.env.HOME || process.env.USERPROFILE || '.', '.claude', 'fmc-data');
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function hash(text) {
  return createHash('sha1').update(text).digest('hex');
}

export function readJson(file, fallback) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export function writeJson(file, value) {
  writeFileSync(file, JSON.stringify(value, null, 2));
}

/** Last lines of a long output, so Claude gets the essential part only. */
export function tail(text, lines = 60) {
  return text.split(/\r?\n/).slice(-lines).join('\n');
}

/** Block the action (PreToolUse) or send feedback to Claude (PostToolUse, Stop). */
export function feedback(message) {
  process.stderr.write(`${message}\n`);
  process.exit(2);
}

/**
 * Wait until everything written to stdout has left the process. On Linux and macOS a write to a
 * pipe is asynchronous: process.exit() right after a large write (check-rules --json | ...) cuts
 * the output at 64 KB.
 */
export function flushStdout() {
  return new Promise((resolve) => process.stdout.write('', resolve));
}

/** Ask the user before the action (PreToolUse permission prompt with the reason). */
export function ask(reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: reason },
    }),
  );
  process.exit(0);
}

/** True when the project is under fmc-standards: formatting and test hooks run only there. */
export function isStandardized(root) {
  return existsSync(path.join(root, '.claude', 'standards'));
}

/**
 * The shared package (fmc-django or @fmc/ui, K04) whose repository contains `target`, or ''.
 * Recognised by the package name in pyproject.toml / package.json, not by the folder name.
 */
export function fmcPackageOf(target) {
  let dir = path.resolve(target);
  try {
    if (!statSync(dir).isDirectory()) dir = path.dirname(dir);
  } catch {
    dir = path.dirname(dir);
  }
  for (;;) {
    let py = '';
    try {
      py = readFileSync(path.join(dir, 'pyproject.toml'), 'utf8');
    } catch {
      // no pyproject.toml here
    }
    if (/^\s*name\s*=\s*["']fmc-django["']/m.test(py)) return 'fmc-django';
    for (const pkg of [path.join(dir, 'package.json'), path.join(dir, 'projects', 'fmc-ui', 'package.json')]) {
      if (readJson(pkg, null)?.name === '@fmc/ui') return '@fmc/ui';
    }
    const up = path.dirname(dir);
    if (up === dir) return '';
    dir = up;
  }
}

/** K05: only the projects that develop the packages ("developsPackages": true) or a package itself may change them. */
export function mayChangePackages(root) {
  return projectSettings(root).developsPackages === true || fmcPackageOf(root) !== '';
}
