// Where a project stands, at a glance (/fmc:stato, Strumenti C23). Script only, no agent:
//   - rules version of the project compared with the installed plugin;
//   - the standardization: state in docs/standardizzazione.md, the std/ branches in order with
//     their last commit, which of them HANDOFF.md reports as closed, the current branch;
//   - the last "Ultima verifica:" line;
//   - the CI of the last std/ branch (or of the current branch), when gh is available;
//   - the holds in the "In attesa" section of HANDOFF.md.
//
// Usage (from the project root): node status.mjs [--no-ci] [--json]
// Exit codes: 0 report written, 2 not a git repository.
//
// FMC_GH: path of a script run with node instead of gh. Only the tests set it.

import path from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { readJson, run } from './lib.mjs';

const args = process.argv.slice(2);
const json = args.includes('--json');
const root = process.cwd();
const pluginRoot = path.resolve(import.meta.dirname, '..');
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** True when the line is the row of the branch in HANDOFF.md: "- `std/2-backend`: ..." or "- std/2-backend: ...". */
const branchRow = (line, name) => new RegExp(`^\\s*[-*]\\s*\`?${escape(name)}\`?\\s*:`).test(line);
const read = (file) => (existsSync(path.join(root, file)) ? readFileSync(path.join(root, file), 'utf8') : '');
const git = (...a) => run('git', a, { cwd: root });

if (!git('rev-parse', '--git-dir').ok) {
  process.stderr.write('status: not a git repository\n');
  process.exit(2);
}

const handoff = read('HANDOFF.md');
const plan = read(path.join('docs', 'standardizzazione.md'));
const report = {};

// Rules version.
const projectVersion = read(path.join('.claude', 'standards', 'VERSION')).trim() || null;
const pluginVersion = readJson(path.join(pluginRoot, '.claude-plugin', 'plugin.json'), {}).version;
report.rules = { project: projectVersion, plugin: pluginVersion, upToDate: projectVersion === pluginVersion };

// Standardization: state, std/ branches in the order of their number, closed ones.
const state = (plan.match(/^\s*Stato:\s*(.+)$/m) || [null, plan ? 'unknown' : null])[1];
const current = git('rev-parse', '--abbrev-ref', 'HEAD').output.trim();
const refs = git('for-each-ref', '--format=%(refname:short)|%(objectname:short)|%(committerdate:short)', 'refs/heads/std/').stdout;
const branches = refs
  .split(/\r?\n/)
  .filter(Boolean)
  .map((line) => {
    const [name, commit, date] = line.split('|');
    return { name, commit, date, number: Number((name.match(/^std\/(\d+)/) || [0, 999])[1]) };
  })
  .sort((a, b) => a.number - b.number)
  .map(({ number, ...b }) => ({
    ...b,
    current: b.name === current,
    // Closed: HANDOFF.md has the branch row, a line that starts with the branch name and a colon
    // ("- `std/2-backend`: a1b2c3d, verifica su std/1-..., SOLO AVVISI"). A sentence that only
    // mentions the branch does not count.
    closed: handoff.split(/\r?\n/).some((l) => branchRow(l, b.name) && /\b(chius[oa]|PULITO|SOLO AVVISI)\b/i.test(l)),
  }));
report.standardization = { state, current, branches };

// Last verification.
const verifications = [...handoff.matchAll(/Ultima verifica:\s*(\S+)\s+([0-9a-f]{7,40})\s+(\S+)\s+(PULITO|SOLO AVVISI|DA CORREGGERE)/gi)];
const last = verifications.at(-1);
report.verification = last ? { reference: last[1], commit: last[2].slice(0, 7), date: last[3], result: last[4].toUpperCase() } : null;

// CI of the last std/ branch, or of the current branch.
const ciBranch = branches.length ? branches.at(-1).name : current;
if (args.includes('--no-ci')) report.ci = { branch: ciBranch, status: 'not checked' };
else {
  const ghArgs = ['run', 'list', '--branch', ciBranch, '--limit', '1', '--json', 'status,conclusion,workflowName,headSha,createdAt'];
  const ci = process.env.FMC_GH ? run(process.execPath, [process.env.FMC_GH, ...ghArgs]) : run('gh', ghArgs);
  let status = ci.missing ? 'gh not available' : ci.ok ? 'no run' : 'gh failed';
  try {
    const [latest] = ci.ok ? JSON.parse(ci.stdout || '[]') : [];
    if (latest) status = `${latest.status === 'completed' ? latest.conclusion : latest.status} (${latest.workflowName}, ${String(latest.headSha).slice(0, 7)}, ${String(latest.createdAt).slice(0, 10)})`;
  } catch {
    status = 'unreadable answer from gh';
  }
  report.ci = { branch: ciBranch, status };
}

// Holds: the lines of "## In attesa" after its description line ("nessuno" is not a hold).
const holdSection = (handoff.split(/^##\s+In attesa\s*$/m)[1] || '').split(/^##\s/m)[0];
report.holds = holdSection
  .split(/\r?\n/)
  .map((l) => l.trim())
  .filter((l) => /^[-*]\s+/.test(l))
  .map((l) => l.replace(/^[-*]\s+/, ''))
  .filter((l) => !/^(nessuno|nessuna|niente|-)\.?$/i.test(l));

if (json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
else {
  const out = [];
  out.push(`Rules: project ${projectVersion || 'not standardized'}, plugin ${pluginVersion}${report.rules.upToDate ? '' : ' -> /fmc:aggiorna-standard'}`);
  out.push(`Standardization: ${state || 'no plan (docs/standardizzazione.md)'}; current branch ${current}`);
  for (const b of branches) out.push(`  ${b.closed ? 'closed ' : b.current ? 'current' : 'open   '} ${b.name} ${b.commit} ${b.date}`);
  out.push(`Last verification: ${last ? `${report.verification.reference} ${report.verification.commit} ${report.verification.date} ${report.verification.result}` : 'none'}`);
  out.push(`CI of ${ciBranch}: ${report.ci.status}`);
  out.push(`Holds: ${report.holds.length ? '' : 'none'}`);
  for (const h of report.holds) out.push(`  ${h}`);
  process.stdout.write(`${out.join('\n')}\n`);
}
