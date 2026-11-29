// Shared helpers for the fmc hook scripts.
// Hooks receive a JSON payload on stdin and must work on Windows, macOS and Linux.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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
  const result = spawnSync(needsShell ? `"${command}"` : command, quoted, {
    encoding: 'utf8',
    shell: needsShell,
    maxBuffer: 20 * 1024 * 1024,
    ...options,
  });
  return {
    ok: result.status === 0,
    missing: result.error?.code === 'ENOENT',
    status: result.status,
    output: `${result.stdout || ''}${result.stderr || ''}`.trim(),
  };
}

/** First path in the list that exists, or null. */
export function firstExisting(candidates) {
  return candidates.find((c) => c && existsSync(c)) || null;
}

/** Python interpreter of the project: its virtualenv first, then the system one. */
export function findPython(root) {
  const django = path.join(root, 'django');
  const venvs = [path.join(django, '.venv'), path.join(django, 'venv'), path.join(root, '.venv'), path.join(root, 'venv')];
  const bin = isWindows ? path.join('Scripts', 'python.exe') : path.join('bin', 'python');
  return firstExisting(venvs.map((v) => path.join(v, bin))) || (isWindows ? 'python' : 'python3');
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

/** True when the project is under fmc-standards: formatting and test hooks run only there. */
export function isStandardized(root) {
  return existsSync(path.join(root, '.claude', 'standards'));
}
