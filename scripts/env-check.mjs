// Environment check at the start of /fmc:task (step 0c, Strumenti X42) and, for what is missing,
// at session start (session-start.mjs): git status and branch, the project's virtualenv with
// python and ruff, node and angular/node_modules, docker and gh on the PATH.
// Nothing is started: docker and gh are looked up on the PATH, not run, so the check is instant.
//
// Usage (from the project root): node env-check.mjs [--json]
// Exit codes: 0 everything needed is there, 1 something is missing (listed).

import path from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { isWindows, run, venvExecutable } from './lib.mjs';

/** Full path of a program found on the PATH, or null. */
export function onPath(name) {
  const extensions = isWindows ? (process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';').filter(Boolean) : [''];
  for (const dir of (process.env.PATH || '').split(path.delimiter).filter(Boolean)) {
    for (const ext of extensions) {
      // Windows file names are case-insensitive: PATHEXT's .EXE finds gh.exe.
      const candidate = path.join(dir, `${name}${ext}`);
      if (existsSync(candidate)) return candidate;
    }
  }
  return null;
}

/**
 * Items of the environment of the project in `root`: {name, ok, detail, needed}.
 * `needed: false` marks tools that only some work needs (docker, gh): missing ones are reported
 * but do not make the check fail.
 */
export function environment(root) {
  const items = [];
  const branch = run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root });
  if (!branch.ok) {
    items.push({ name: 'git', ok: false, needed: true, detail: 'not a git repository' });
  } else {
    // Raw stdout: the leading spaces of git status matter, never trimmed.
    const changes = run('git', ['status', '--porcelain'], { cwd: root }).stdout.split(/\r?\n/).filter(Boolean).length;
    items.push({ name: 'git', ok: true, needed: true, detail: `branch ${branch.output.trim()}, ${changes ? `${changes} uncommitted changes` : 'clean'}` });
  }
  if (existsSync(path.join(root, 'django'))) {
    const python = venvExecutable(root, 'python');
    items.push({ name: 'python', ok: Boolean(python), needed: true, detail: python || 'no virtualenv (.venv or venv in django/, the project or its parent folder)' });
    const ruff = venvExecutable(root, 'ruff');
    items.push({ name: 'ruff', ok: Boolean(ruff), needed: true, detail: ruff || 'not installed in the virtualenv' });
  }
  const major = Number(process.versions.node.split('.')[0]);
  items.push({ name: 'node', ok: major >= 22, needed: true, detail: `${process.versions.node}${major >= 22 ? '' : ' (22 or newer needed)'}` });
  if (existsSync(path.join(root, 'angular'))) {
    const modules = existsSync(path.join(root, 'angular', 'node_modules'));
    items.push({ name: 'node_modules', ok: modules, needed: true, detail: modules ? 'angular/node_modules' : 'missing: npm ci in angular/' });
  }
  // Shared packages pinned from vendor/ (K04): the file is downloaded, never committed.
  const pins = [
    ['django', 'requirements.txt', /^\s*(?:\.\/)?vendor\/(fmc_django-\d+\.\d+\.\d+-py3-none-any\.whl)\s*(?:#.*)?$/m],
    ['angular', 'package.json', /"@fmc\/ui"\s*:\s*"file:(?:\.\/)?vendor\/(fmc-ui-\d+\.\d+\.\d+\.tgz)"/],
  ];
  for (const [side, file, pattern] of pins) {
    const pinFile = path.join(root, side, file);
    const pinned = existsSync(pinFile) ? pattern.exec(readFileSync(pinFile, 'utf8'))?.[1] : null;
    if (!pinned) continue;
    const found = existsSync(path.join(root, side, 'vendor', pinned));
    items.push({ name: `${side}/vendor`, ok: found, needed: false, detail: found ? pinned : `${pinned} missing: node .claude/standards/fetch-packages.mjs` });
  }
  for (const name of ['docker', 'gh']) {
    const found = onPath(name);
    items.push({ name, ok: Boolean(found), needed: false, detail: found || 'not on the PATH' });
  }
  return items;
}

/** One line with what is missing (with neededOnly, only what every task needs), or '' when nothing is. */
export function missingSummary(items, { neededOnly = false } = {}) {
  const missing = items.filter((i) => !i.ok && (i.needed || !neededOnly));
  return missing.length ? missing.map((i) => `${i.name} (${i.detail})`).join(', ') : '';
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const items = environment(process.cwd());
  const failed = items.some((i) => !i.ok && i.needed);
  if (process.argv.includes('--json')) process.stdout.write(`${JSON.stringify(items, null, 2)}\n`);
  else {
    const lines = items.map((i) => `${i.ok ? 'ok  ' : i.needed ? 'MISS' : 'warn'} ${i.name}: ${i.detail}`);
    lines.push(`env-check: ${failed ? 'something needed is missing' : 'ok'}`);
    process.stdout.write(`${lines.join('\n')}\n`);
  }
  process.exitCode = failed ? 1 : 0;
}
