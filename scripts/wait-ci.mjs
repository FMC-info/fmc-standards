// Waits for the GitHub Actions runs of a branch's last commit (Strumenti X38), for
// /fmc:standardizza (push of a std/N branch) and /fmc:rilascio. Needs the GitHub CLI (gh), logged in.
//
// Usage (from the project root): node wait-ci.mjs <branch> [--commit <sha>] [--timeout <minutes>] [--json]
//   --commit   the commit to wait for (default: the tip of <branch> in this clone)
//   --timeout  minutes before giving up (default 30)
// Output: GREEN, RED with the failed workflow, job and step, NONE (no run for that commit within
// 3 minutes of starting) or TIMEOUT.
// Exit codes: 0 green, 1 red, 2 error (gh missing, not logged in, unknown branch), 3 none, 4 timeout.
//
// FMC_GH: path of a script run with node instead of gh. Only the tests set it.

import { run, sleep } from './lib.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i !== -1 && args[i + 1] ? args[i + 1] : fallback;
};
const json = args.includes('--json');
const branch = args.find((a, i) => !a.startsWith('--') && !['--commit', '--timeout'].includes(args[i - 1]));
const timeoutMs = Number(option('timeout', 30)) * 60 * 1000;
const pollMs = Number(process.env.FMC_CI_POLL_MS || 15000);
const noRunMs = Number(process.env.FMC_CI_NO_RUN_MS || 3 * 60 * 1000);

function finish(result, code) {
  if (json) process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  else {
    const lines = [`wait-ci: ${result.status}${result.commit ? ` (${result.branch} ${result.commit.slice(0, 7)})` : ''}`];
    for (const run of result.runs || []) lines.push(`  ${run.conclusion || run.status} ${run.workflow} ${run.url || ''}`.trimEnd());
    for (const failure of result.failures || []) lines.push(`  FAILED ${failure.workflow} > ${failure.job}${failure.step ? ` > ${failure.step}` : ''}`);
    if (result.message) lines.push(`  ${result.message}`);
    process.stdout.write(`${lines.join('\n')}\n`);
  }
  process.exitCode = code;
}

function gh(ghArgs) {
  if (process.env.FMC_GH) return run(process.execPath, [process.env.FMC_GH, ...ghArgs]);
  return run('gh', ghArgs);
}

if (!branch) {
  finish({ status: 'ERROR', message: 'Usage: node wait-ci.mjs <branch> [--commit <sha>] [--timeout <minutes>] [--json]' }, 2);
} else {
  const tip = run('git', ['rev-parse', '--verify', `${branch}^{commit}`]);
  const commit = option('commit', tip.ok ? tip.output.trim() : '');
  if (!commit) {
    finish({ status: 'ERROR', branch, message: `Unknown branch ${branch} in this clone: pass --commit <sha>.` }, 2);
  } else {
    const started = Date.now();
    let outcome = null;
    while (!outcome) {
      const list = gh(['run', 'list', '--branch', branch, '--commit', commit, '--limit', '20', '--json', 'databaseId,status,conclusion,workflowName,url']);
      if (!list.ok) {
        outcome = [{ status: 'ERROR', branch, commit, message: list.missing ? 'GitHub CLI (gh) not found.' : `gh run list failed: ${list.output.split('\n')[0]}` }, 2];
        break;
      }
      let runs = [];
      try {
        runs = JSON.parse(list.stdout || '[]').map((r) => ({ id: r.databaseId, status: r.status, conclusion: r.conclusion, workflow: r.workflowName, url: r.url }));
      } catch {
        outcome = [{ status: 'ERROR', branch, commit, message: 'Unreadable answer from gh run list.' }, 2];
        break;
      }
      const elapsed = Date.now() - started;
      if (!runs.length && elapsed >= noRunMs) {
        outcome = [{ status: 'NONE', branch, commit, runs, message: 'No CI run for this commit: was the branch pushed, and does the workflow run on it?' }, 3];
      } else if (runs.length && runs.every((r) => r.status === 'completed')) {
        const failed = runs.filter((r) => !['success', 'skipped', 'neutral'].includes(r.conclusion));
        if (!failed.length) {
          outcome = [{ status: 'GREEN', branch, commit, runs }, 0];
        } else {
          const failures = [];
          for (const r of failed) {
            const view = gh(['run', 'view', String(r.id), '--json', 'jobs']);
            let jobs = [];
            try {
              jobs = JSON.parse(view.stdout || '{}').jobs || [];
            } catch {
              jobs = [];
            }
            const bad = jobs.filter((j) => j.conclusion && !['success', 'skipped', 'neutral'].includes(j.conclusion));
            if (!bad.length) failures.push({ workflow: r.workflow, job: r.conclusion });
            for (const job of bad) {
              const step = (job.steps || []).find((s) => s.conclusion === 'failure');
              failures.push({ workflow: r.workflow, job: job.name, step: step?.name });
            }
          }
          outcome = [{ status: 'RED', branch, commit, runs, failures }, 1];
        }
      } else if (elapsed >= timeoutMs) {
        outcome = [{ status: 'TIMEOUT', branch, commit, runs, message: `Still running after ${Math.round(timeoutMs / 60000)} minutes.` }, 4];
      } else {
        await sleep(pollMs);
      }
    }
    finish(...outcome);
  }
}
