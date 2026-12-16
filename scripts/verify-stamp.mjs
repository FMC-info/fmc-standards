// Writes the "Ultima verifica:" line of /fmc:verifica (step 3, Strumenti X40) in HANDOFF.md:
//   - Ultima verifica: <reference> <full commit of HEAD> <YYYY-MM-DD> <PULITO | SOLO AVVISI | DA CORREGGERE>
// The model only passes the reference and the result. shell-guard.mjs reads this line before a
// push, merge or pull request to main (Q24), so the format must not change.
//
// Usage (from the project root): node verify-stamp.mjs <reference> <PULITO|SOLO-AVVISI|DA-CORREGGERE>
//   The result can be written with a space or a dash: "SOLO AVVISI" or SOLO-AVVISI.
// The line replaces the previous one wherever it is; otherwise it goes at the top of "## In corso"
// (a section that is created at the end of the file when missing). HANDOFF.md is the only file
// the verification changes, so the stamp is refused while other files have uncommitted changes.
// Exit codes: 0 written, 1 refused (uncommitted changes), 2 usage error.

import path from 'node:path';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { run } from './lib.mjs';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const reference = args[0];
const result = args.slice(1).join(' ').replace(/-/g, ' ').toUpperCase();
const RESULTS = ['PULITO', 'SOLO AVVISI', 'DA CORREGGERE'];
const root = process.cwd();

if (!reference || !RESULTS.includes(result)) {
  process.stderr.write('Usage: node verify-stamp.mjs <reference> <PULITO|SOLO-AVVISI|DA-CORREGGERE>\n');
  process.exit(2);
}

// Uncommitted changes other than HANDOFF.md: the verification would not describe HEAD.
const dirty = run('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: root })
  .stdout.split(/\r?\n/)
  .filter(Boolean)
  .map((line) => line.slice(3))
  .filter((file) => file !== 'HANDOFF.md');
if (dirty.length) {
  process.stderr.write(`verify-stamp: refused, uncommitted changes in ${dirty.slice(0, 5).join(', ')}${dirty.length > 5 ? ` and ${dirty.length - 5} more` : ''}. Commit them and verify again.\n`);
  process.exit(1);
}

const head = run('git', ['rev-parse', 'HEAD'], { cwd: root });
if (!head.ok) {
  process.stderr.write('verify-stamp: no commit in this repository.\n');
  process.exit(2);
}

// Local date (the day the user sees), not the UTC one (D07).
const now = new Date();
const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
const line = `- Ultima verifica: ${reference} ${head.output.trim()} ${day} ${result}`;

const file = path.join(root, 'HANDOFF.md');
const original = existsSync(file) ? readFileSync(file, 'utf8') : '# Stato del lavoro\n';
const eol = original.includes('\r\n') ? '\r\n' : '\n';
const lines = original.split(/\r?\n/);
const existing = lines.findIndex((l) => /^\s*-?\s*Ultima verifica:/.test(l));
if (existing !== -1) {
  lines[existing] = line;
} else {
  const section = lines.findIndex((l) => /^##\s+In corso\s*$/i.test(l));
  if (section !== -1) lines.splice(section + 1, 0, line);
  else {
    while (lines.length && lines.at(-1) === '') lines.pop();
    lines.push('', '## In corso', line, '');
  }
}
writeFileSync(file, lines.join(eol));
process.stdout.write(`verify-stamp: ${line.slice(2)}\n`);
