// Steps 1-2 of /fmc:commit (Strumenti X37): what goes into the commit, what stays out, secrets.
// The model only writes the message and decides how to split mixed work.
//
// Usage (from the project root): node commit-prep.mjs [--json]
// Output:
//   INCLUDE   files that can go into the commit, grouped by area (backend, frontend, ...);
//   LEAVE OUT untracked files that never go into a commit (screenshots, Playwright and
//             visual-check folders, review notes, local databases), with the ones .gitignore
//             does not cover yet;
//   BLOCKED   files or lines that must not be committed (.env, keys, secrets, node_modules,
//             .pyc, db.sqlite3, media/).
// Exit codes: 0 nothing blocked, 1 something blocked, 2 not a git repository.

import path from 'node:path';
import { readFileSync, statSync } from 'node:fs';
import { run, toPosix } from './lib.mjs';
import { findSecret, TEST_FILE } from './secrets.mjs';

const json = process.argv.includes('--json');
const root = process.cwd();

const top = run('git', ['rev-parse', '--show-toplevel'], { cwd: root });
if (!top.ok) {
  process.stderr.write('commit-prep: not a git repository\n');
  process.exit(2);
}

// --- Files that changed -------------------------------------------------------------------
// -z keeps names with spaces and non-ASCII letters intact; renames carry the old name next.
const status = run('git', ['status', '--porcelain=v1', '-z', '--untracked-files=all'], { cwd: root }).stdout;
const entries = [];
const parts = status.split('\0');
for (let i = 0; i < parts.length; i++) {
  const item = parts[i];
  if (item.length < 4) continue;
  const code = item.slice(0, 2);
  const file = item.slice(3);
  if (code[0] === 'R' || code[0] === 'C') i++; // skip the old name of a rename or copy
  entries.push({ code, file: toPosix(file), untracked: code === '??', deleted: code.includes('D') });
}

// --- Never in a commit, and the reason --------------------------------------------------------
const BLOCKED = [
  [/(^|\/)\.env(\.[^/]*)?$/, '.env file', (f) => !/\.env\.example$/.test(f)],
  [/(^|\/)(id_rsa|id_ed25519|id_ecdsa)$|\.(pem|key|p12|pfx)$/i, 'private key'],
  [/(^|\/)node_modules\//, 'node_modules'],
  [/\.py[co]$|(^|\/)__pycache__\//, 'compiled Python'],
  [/(^|\/)db\.sqlite3$/, 'local database'],
  [/(^|\/)media\//, 'uploaded files (media/)'],
];
// Untracked work files that stay out of every commit (/fmc:commit, step 1).
const LEAVE_OUT = [
  [/^[^/]+\.(png|jpe?g|webp|gif)$/i, 'screenshot in the project root'],
  [/(^|\/)\.playwright-mcp\//, 'Playwright output'],
  [/(^|\/)\.claude\/(visual-check|ux-varianti|dev-servers)\//, 'temporary Claude Code folder'],
  [/(^|\/)docs\/ux-review\//, 'UI review notes'],
  [/(^|\/)\.claude\/agents-log\.jsonl(\.1)?$/, 'agents log'],
  [/^[^/]+\.(csv|xlsx|xls|json|sql|dump)$/i, 'data export in the project root'],
];

// Areas, to spot mixed work (/fmc:commit, step 1). The first match wins.
const AREAS = [
  [/(^|\/)migrations\//, 'migrations'],
  [/^django\//, 'backend'],
  [/^angular\//, 'frontend'],
  [/^\.github\/|(^|\/)Dockerfile|(^|\/)compose[^/]*\.ya?ml$|(^|\/)nginx\/|docker-entrypoint/, 'ci and production'],
  [/^\.claude\/|(^|\/)CLAUDE\.md$/, 'Claude Code setup'],
  [/^docs\/|\.md$/, 'documents'],
];
const areaOf = (file) => (AREAS.find(([pattern]) => pattern.test(file)) || [null, 'other'])[1];

const include = [];
const leaveOut = [];
const blocked = [];
for (const entry of entries) {
  const block = BLOCKED.find(([pattern, , extra]) => pattern.test(entry.file) && (!extra || extra(entry.file)));
  if (block && !entry.deleted) {
    blocked.push({ file: entry.file, reason: block[1] });
    continue;
  }
  const out = entry.untracked && LEAVE_OUT.find(([pattern]) => pattern.test(entry.file));
  if (out) {
    leaveOut.push({ file: entry.file, reason: out[1] });
    continue;
  }
  include.push({ file: entry.file, status: entry.code.trim() || entry.code, area: areaOf(entry.file) });
}

// Leave-out files that .gitignore does not cover yet: propose adding them.
const notIgnored = [];
for (const item of leaveOut) {
  // An untracked file listed by git status is never ignored; report its folder (or the file).
  const folder = item.file.includes('/') ? `${item.file.slice(0, item.file.lastIndexOf('/') + 1)}` : item.file;
  if (!notIgnored.includes(folder)) notIgnored.push(folder);
}

// --- Secrets in what is about to be committed ---------------------------------------------------
// Added lines of tracked files (staged and not) and the whole content of new files.
const diff = run('git', ['diff', 'HEAD', '--no-color', '-U0'], { cwd: root });
const addedByFile = new Map();
let current = null;
for (const line of (diff.ok ? diff.stdout : '').split('\n')) {
  const header = line.match(/^\+\+\+ b\/(.+)$/);
  if (header) {
    current = header[1];
    continue;
  }
  if (current && line.startsWith('+') && !line.startsWith('+++')) {
    addedByFile.set(current, `${addedByFile.get(current) || ''}${line.slice(1)}\n`);
  }
}
for (const item of include.filter((i) => i.status === '??')) {
  try {
    const full = path.join(root, item.file);
    if (statSync(full).size < 1024 * 1024) addedByFile.set(item.file, readFileSync(full, 'utf8'));
  } catch {
    // unreadable: nothing to scan
  }
}
for (const [file, text] of addedByFile) {
  if (TEST_FILE.test(file)) continue;
  const label = findSecret(text);
  if (label && include.some((i) => i.file === file)) blocked.push({ file, reason: label });
}

// --- Report ---------------------------------------------------------------------------------
const areas = {};
for (const item of include) (areas[item.area] ||= []).push(item.file);
const report = { include, areas, leaveOut, notIgnored, blocked };

if (json) {
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} else {
  const out = [];
  out.push(`INCLUDE (${include.length})`);
  for (const [area, files] of Object.entries(areas)) {
    out.push(`  ${area}:`);
    for (const file of files) out.push(`    ${include.find((i) => i.file === file).status.padEnd(2)} ${file}`);
  }
  if (Object.keys(areas).length > 1) out.push(`  ${Object.keys(areas).length} areas: check whether this is one piece of work or several commits.`);
  if (leaveOut.length) {
    out.push(`LEAVE OUT (${leaveOut.length})`);
    for (const item of leaveOut) out.push(`  ${item.file} (${item.reason})`);
    out.push(`  Not in .gitignore yet: ${notIgnored.join(', ')}`);
  }
  if (blocked.length) {
    out.push(`BLOCKED (${blocked.length})`);
    for (const item of blocked) out.push(`  ${item.file}: ${item.reason}`);
  }
  out.push(blocked.length ? 'commit-prep: blocked, do not commit.' : 'commit-prep: ok.');
  process.stdout.write(`${out.join('\n')}\n`);
}
await new Promise((resolve) => process.stdout.write('', resolve));
process.exit(blocked.length ? 1 : 0);
