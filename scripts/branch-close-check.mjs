// Coordinator's check at the end of a macro-part of /fmc:standardizza (step 6.2, Strumenti X39),
// without reading the code:
//   - the commits the executor reported exist on the branch (<base>..<branch>);
//   - the working tree is clean;
//   - HANDOFF.md has the branch row (branch name and one of its commits) and an
//     "Ultima verifica:" line on <base> whose commit is on the branch, not DA CORREGGERE (Q26);
//   - with PostgreSQL in production (PROGETTO.md), the last fmc-check (.git/fmc-check-last.json)
//     ran on a commit of the branch with --postgres green and nothing failed (Q26, B-18 of bartolomeo:
//     SQLite in memory let through 5 tests that failed only on PostgreSQL in the CI). Asked only when the
//     branch changes what the database sees (backend code that is not a test, migrations, requirements),
//     and again only when such a file changed after the commit of that run: a branch of frontend,
//     translations or documents never waits for PostgreSQL.
//
// Usage (from the project root): node branch-close-check.mjs <base> <branch> [--commits a1b2c3d,e4f5a6b] [--json]
// Exit codes: 0 everything in place, 1 something missing (listed), 2 usage error or unknown branch.

import path from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { readJson, run } from './lib.mjs';
import { fmcCheckRecordPath, postgresInProduction } from './postgres-temp.mjs';

const args = process.argv.slice(2);
const json = args.includes('--json');
const commitsArg = args.includes('--commits') ? args[args.indexOf('--commits') + 1] || '' : '';
const [base, branch] = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--commits');
const root = process.cwd();

function finish(report, code) {
  if (json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  else {
    const lines = [`branch-close-check: ${report.ok ? 'YES' : 'NO'}${branch ? ` (${base}..${branch})` : ''}`];
    for (const item of report.checks || []) lines.push(`  ${item.ok ? 'ok  ' : 'MISS'} ${item.what}${item.detail ? `: ${item.detail}` : ''}`);
    if (report.message) lines.push(`  ${report.message}`);
    process.stdout.write(`${lines.join('\n')}\n`);
  }
  process.exitCode = code;
}

const verify = (ref) => run('git', ['rev-parse', '--verify', `${ref}^{commit}`], { cwd: root });

if (!base || !branch) {
  finish({ ok: false, message: 'Usage: node branch-close-check.mjs <base> <branch> [--commits a1b2c3d,e4f5a6b] [--json]' }, 2);
} else if (!verify(base).ok || !verify(branch).ok) {
  finish({ ok: false, message: `Unknown branch: ${verify(base).ok ? branch : base}.` }, 2);
} else {
  const checks = [];
  // Full hashes of the branch's own commits.
  const log = run('git', ['log', '--format=%H', `${base}..${branch}`], { cwd: root });
  const own = log.stdout.split(/\r?\n/).filter(Boolean);
  checks.push({ what: 'commits on the branch', ok: own.length > 0, detail: `${own.length}` });

  const reported = commitsArg.split(',').map((c) => c.trim().toLowerCase()).filter(Boolean);
  const missing = reported.filter((c) => !own.some((h) => h.startsWith(c)));
  if (reported.length) checks.push({ what: 'reported commits present', ok: !missing.length, detail: missing.length ? `not on ${branch}: ${missing.join(', ')}` : `${reported.length}` });

  // Raw stdout: the leading spaces of git status matter, never trimmed.
  const dirty = run('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: root }).stdout.split(/\r?\n/).filter(Boolean);
  checks.push({ what: 'clean working tree', ok: !dirty.length, detail: dirty.length ? dirty.slice(0, 5).map((l) => l.slice(3)).join(', ') + (dirty.length > 5 ? ` and ${dirty.length - 5} more` : '') : '' });

  // HANDOFF.md as committed on the branch (what the push will send).
  const shown = run('git', ['show', `${branch}:HANDOFF.md`], { cwd: root });
  const handoff = shown.ok ? shown.stdout : existsSync(path.join(root, 'HANDOFF.md')) ? readFileSync(path.join(root, 'HANDOFF.md'), 'utf8') : '';
  checks.push({ what: 'HANDOFF.md on the branch', ok: shown.ok, detail: shown.ok ? '' : 'not committed on the branch' });

  const onBranch = (sha) => own.some((h) => h.startsWith(sha.toLowerCase()));
  const branchRow = handoff.split(/\r?\n/).find((line) => line.includes(branch) && [...line.matchAll(/\b[0-9a-f]{7,40}\b/gi)].some((m) => onBranch(m[0])));
  checks.push({ what: 'branch row in HANDOFF.md', ok: Boolean(branchRow), detail: branchRow ? branchRow.trim().slice(0, 100) : `no line with ${branch} and one of its commits` });

  const verifications = [...handoff.matchAll(/Ultima verifica:\s*(\S+)\s+([0-9a-f]{7,40})\s+(\S+)\s+(PULITO|SOLO AVVISI|DA CORREGGERE)/gi)];
  const last = verifications.at(-1);
  let detail = 'no "Ultima verifica:" line';
  let ok = false;
  if (last) {
    const [, ref, sha, , result] = last;
    if (ref !== base) detail = `verification on ${ref}, expected ${base}`;
    else if (!onBranch(sha)) detail = `commit ${sha.slice(0, 7)} is not on ${branch}`;
    else if (/DA CORREGGERE/i.test(result)) detail = 'result DA CORREGGERE';
    else {
      ok = true;
      detail = `${ref} ${sha.slice(0, 7)} ${result.toUpperCase()}`;
    }
  }
  checks.push({ what: 'verification of the branch', ok, detail });

  if (postgresInProduction(root)) {
    // What the database sees: backend Python that is not a test (models, migrations, queries) and the requirements.
    const seenByDatabase = (file) =>
      /^django\//.test(file) &&
      (/requirements[^/]*\.txt$/.test(file) || (/\.py$/.test(file) && !/(^|\/)tests?\//.test(file) && !/(^|\/)test_[^/]*\.py$/.test(file)));
    const changedBetween = (from, to) =>
      run('git', ['diff', '--name-only', from, to], { cwd: root }).stdout.split(/\r?\n/).filter(Boolean).filter(seenByDatabase);
    const mergeBase = run('git', ['merge-base', base, branch], { cwd: root }).stdout.trim() || base;
    const what = 'fmc-check --postgres green on the branch';
    if (!changedBetween(mergeBase, branch).length) {
      checks.push({ what, ok: true, detail: 'not needed: no backend code, migration or requirement changed on the branch' });
    } else {
      const recordPath = fmcCheckRecordPath(root);
      const last = recordPath ? readJson(recordPath, null) : null;
      let pgDetail = 'no fmc-check record (.git/fmc-check-last.json): run fmc-check --postgres';
      let pgOk = false;
      if (last) {
        if (!last.commit || !onBranch(last.commit)) pgDetail = `last fmc-check ran on ${String(last.commit || 'no commit').slice(0, 7)}, not on ${branch}`;
        else if (last.failed?.length) pgDetail = `last fmc-check failed: ${last.failed.join(', ')}`;
        else if (last.postgres !== 'PASS') pgDetail = `last fmc-check without PostgreSQL (${last.postgres}): run fmc-check --postgres`;
        else {
          const after = changedBetween(last.commit, branch);
          if (after.length) pgDetail = `backend changed after the PostgreSQL run on ${last.commit.slice(0, 7)} (${after.slice(0, 3).join(', ')}${after.length > 3 ? ` and ${after.length - 3} more` : ''}): run fmc-check --postgres again`;
          else {
            pgOk = true;
            pgDetail = `${last.commit.slice(0, 7)}${last.dirty ? ', with uncommitted changes' : ''}`;
          }
        }
      }
      checks.push({ what, ok: pgOk, detail: pgDetail });
    }
  }

  const allOk = checks.every((c) => c.ok);
  finish({ ok: allOk, base, branch, checks }, allOk ? 0 : 1);
}
