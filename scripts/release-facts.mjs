// Facts for a release report, collected without AI (Strumenti X05).
// fmc:release-checker used to read every file one by one; this script lists what changed since
// what runs in production and flags what needs a decision. The starting point, in order: --since,
// the commit of the line "- In produzione: <image tag> (<commit>), <date>" in PROGETTO.md (P05),
// the last release-* tag, the first commit. The agent only judges the flagged cases.
//
// Usage (from the project root): node release-facts.mjs [--since <ref>] [--target <ref>] [--json]
// Exit codes: 0 report written, 2 not a git repository, unknown ref, or no starting point: without
// --since and without the line "- In produzione:" in PROGETTO.md it stops (P06), because the last
// release-* tag may be ahead of production and the report would miss migrations never applied.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { flushStdout, run, toPosix } from './lib.mjs';

const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : '');
const json = args.includes('--json');
const root = process.cwd();
const git = (...a) => run('git', a, { cwd: root });

if (!git('rev-parse', '--git-dir').ok) {
  process.stdout.write('release-facts: not a git repository.\n');
  process.exit(2);
}

const target = option('--target') || 'HEAD';
const lastTag = git('describe', '--tags', '--abbrev=0', '--match', 'release-*', target);
// What runs in production, from the Facts of PROGETTO.md (written by /fmc:rilascio server).
const production = (() => {
  const file = path.join(root, 'PROGETTO.md');
  const line = existsSync(file) ? readFileSync(file, 'utf8').match(/^- In produzione:\s*(\S+)\s*\(([0-9a-f]{7,40})\)/m) : null;
  return line ? { image: line[1], commit: line[2] } : null;
})();
let sinceSource = 'option --since';
let since = option('--since');
if (!since && production) [since, sinceSource] = [production.commit, `production (PROGETTO.md: image ${production.image})`];
if (!since) {
  process.stdout.write(
    'release-facts: no starting point. PROGETTO.md has no "- In produzione: <image tag> (<commit>), <date>" line (P05, P06):\n' +
      '  derive what runs in production from the server (docker inspect of the backend, showmigrations), write the line, or pass --since <commit>.\n' +
      `  The last release-* tag${lastTag.ok ? ` (${lastTag.stdout.trim()})` : ''} is not a starting point: it may never have reached production.\n`,
  );
  process.exit(2);
}
for (const ref of [since, target]) {
  if (!git('rev-parse', '--verify', '--quiet', `${ref}^{commit}`).ok) {
    process.stdout.write(`release-facts: unknown ref ${ref}.\n`);
    process.exit(2);
  }
}
const range = `${since}..${target}`;
const show = (ref, file) => {
  const res = git('show', `${ref}:${file}`);
  return res.ok ? res.stdout : '';
};
const changedFiles = (...pathspec) =>
  git('diff', '--name-only', range, '--', ...pathspec).stdout.split(/\r?\n/).filter(Boolean).map(toPosix);

// --- Commits -------------------------------------------------------------------
const commits = git('log', '--format=%h %s', range).stdout.split(/\r?\n/).filter(Boolean);
const stat = git('diff', '--shortstat', range).stdout.trim();

// --- Migrations: destructive and irreversible operations ---------------------------
function migrationFacts(file) {
  const added = !show(since, file);
  const text = show(target, file);
  if (!text) return { file, removed: true, destructive: [], irreversible: [], review: [] };
  const destructive = ['RemoveField', 'DeleteModel', 'RemoveConstraint', 'RemoveIndex', 'RenameField', 'RenameModel'].filter((op) => new RegExp(`migrations\\.${op}\\(`).test(text));
  const review = ['AlterField', 'AlterUniqueTogether', 'AddConstraint'].filter((op) => new RegExp(`migrations\\.${op}\\(`).test(text));
  const irreversible = [];
  // RunPython(forward) with no reverse, or with noop as reverse of a data change.
  for (const m of text.matchAll(/migrations\.RunPython\(([^)]*)\)/g)) {
    const parts = m[1].split(',').map((p) => p.trim()).filter(Boolean);
    const reverse = parts.find((p) => p.startsWith('reverse_code=')) || parts[1];
    if (!reverse) irreversible.push('RunPython without reverse_code');
    else if (/noop/.test(reverse)) irreversible.push('RunPython with noop as reverse');
  }
  for (const m of text.matchAll(/migrations\.RunSQL\(([\s\S]*?)\)\s*,?\s*\n/g)) {
    if (!/reverse_sql\s*=/.test(m[1]) && m[1].split(',').length < 2) irreversible.push('RunSQL without reverse_sql');
  }
  return { file, added, destructive, irreversible, review };
}
const migrations = changedFiles('*/migrations/*.py')
  .filter((f) => !f.endsWith('__init__.py'))
  .map(migrationFacts);

// --- .env.example keys ----------------------------------------------------------
const keysOf = (text) => new Set([...text.matchAll(/^\s*([A-Z][A-Z0-9_]*)\s*=/gm)].map((m) => m[1]));
const envFiles = changedFiles('*.env.example', '.env.example').map((file) => {
  const before = keysOf(show(since, file));
  const after = keysOf(show(target, file));
  return { file, added: [...after].filter((k) => !before.has(k)), removed: [...before].filter((k) => !after.has(k)) };
});

// --- Dependencies -----------------------------------------------------------------
function pythonDeps(text) {
  const deps = new Map();
  for (const line of text.split(/\r?\n/)) {
    const clean = line.replace(/#.*/, '').trim();
    if (!clean || clean.startsWith('-')) continue;
    const m = clean.match(/^([A-Za-z0-9_.-]+)(?:\[[^\]]*\])?\s*(?:@\s*(\S+)|([=<>!~]=?[^;\s]*))?/);
    if (m) deps.set(m[1].toLowerCase(), m[2] || m[3] || '');
  }
  return deps;
}
function npmDeps(text) {
  try {
    const pkg = JSON.parse(text);
    return new Map(Object.entries({ ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) }));
  } catch {
    return new Map();
  }
}
function compare(file, parse) {
  const before = parse(show(since, file));
  const after = parse(show(target, file));
  const out = [];
  for (const [name, version] of after) {
    if (!before.has(name)) out.push(`+ ${name} ${version}`.trim());
    else if (before.get(name) !== version) out.push(`~ ${name} ${before.get(name)} -> ${version}`);
  }
  for (const [name, version] of before) if (!after.has(name)) out.push(`- ${name} ${version}`.trim());
  return { file, changes: out };
}
const dependencies = [
  ...changedFiles('*requirements*.txt').map((f) => compare(f, pythonDeps)),
  ...changedFiles('package.json', '*/package.json').map((f) => compare(f, npmDeps)),
].filter((d) => d.changes.length);
const buildFiles = changedFiles('*Dockerfile*', '*entrypoint*', '*compose*.yml', '.github/workflows/*', 'NGINX.CONF', '*nginx*.conf');

// --- Services (P12) ----------------------------------------------------------------
function services() {
  const progetto = path.join(root, 'PROGETTO.md');
  if (!existsSync(progetto)) return [];
  const text = show(target, 'PROGETTO.md');
  const section = text.split(/^## Servizi\b/m)[1]?.split(/^## /m)[0] || '';
  const table = section.split(/\r?\n/).filter((l) => /^\|/.test(l) && !/^\|\s*:?-/.test(l));
  const cellsOf = (row) => row.split('|').slice(1, -1).map((c) => c.trim().replace(/`/g, ''));
  const header = cellsOf(table[0] || '').map((h) => h.toLowerCase());
  const instanceColumn = header.findIndex((h) => h.startsWith('istanza'));
  return table
    .slice(1)
    .map(cellsOf)
    .filter((cells) => cells[0])
    .map((cells) => {
      const name = cells[0];
      const image = cells[1];
      const state = cells.at(-1);
      const instance = instanceColumn >= 0 ? cells[instanceColumn] || '' : '';
      // Folder name: the short name before any description, e.g. "Photon (ricerca ...)" -> photon.
      const slug = name.split('(')[0].trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const shared = /condivis|shared-/i.test(instance);
      let action = 'nothing';
      if (/da installare/i.test(state)) action = 'install before the release';
      else if (/da togliere/i.test(state)) action = 'remove after the release';
      else if (/installato/i.test(state) && image && !state.includes(image)) action = `update before the release (declared ${image})`;
      // A shared service is installed from the scripts of fmc-standards (P12): the site has none.
      if (shared) return { name, image, state, shared, action: action === 'nothing' ? 'check it is installed at the declared version and answers' : action, missingFiles: [] };
      const folder = path.join(root, 'deploy', 'services', slug);
      const missing = ['compose.yml', 'install.sh', 'README.md'].filter((f) => !existsSync(path.join(folder, f)));
      return { name, image, state, shared, action, missingFiles: existsSync(folder) ? missing : [`deploy/services/${slug}/`] };
    });
}

// --- CI ---------------------------------------------------------------------------
function ci() {
  const sha = git('rev-parse', target).stdout.trim();
  const res = run('gh', ['run', 'list', '--commit', sha, '--json', 'name,status,conclusion', '--limit', '10'], { cwd: root });
  if (res.missing) return { available: false, note: 'gh not installed: check the CI on GitHub' };
  if (!res.ok) return { available: false, note: `gh failed: ${res.output.split(/\r?\n/)[0]}` };
  try {
    return { available: true, commit: sha.slice(0, 7), runs: JSON.parse(res.stdout) };
  } catch {
    return { available: false, note: 'gh returned something unreadable' };
  }
}

const report = {
  since,
  sinceSource,
  production,
  target,
  commits,
  stat,
  migrations,
  env: envFiles,
  dependencies,
  buildFiles,
  services: services(),
  ci: ci(),
};

if (json) {
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  await flushStdout();
  process.exit(0);
}

const out = [];
out.push(`Range: ${since}..${target} (from: ${sinceSource})`);
out.push(`Commits: ${commits.length}${stat ? ` - ${stat}` : ''}`);
for (const c of commits.slice(0, 60)) out.push(`  ${c}`);
if (commits.length > 60) out.push(`  ... ${commits.length - 60} more`);
out.push('', `Migrations: ${migrations.length}`);
for (const m of migrations) {
  const flags = [
    m.removed && 'REMOVED FILE',
    m.destructive.length && `DESTRUCTIVE: ${m.destructive.join(', ')}`,
    m.irreversible.length && `IRREVERSIBLE: ${[...new Set(m.irreversible)].join(', ')}`,
    m.review.length && `check: ${m.review.join(', ')}`,
  ].filter(Boolean);
  out.push(`  ${m.file}${m.added === false ? ' (changed, was already committed)' : ''}${flags.length ? ` - ${flags.join('; ')}` : ''}`);
}
out.push('', '.env.example:');
if (!envFiles.length) out.push('  no changes');
for (const e of envFiles) out.push(`  ${e.file}: new ${e.added.join(', ') || '-'}; removed ${e.removed.join(', ') || '-'}`);
out.push('', 'Dependencies:');
if (!dependencies.length) out.push('  no changes');
for (const d of dependencies) for (const c of d.changes) out.push(`  ${d.file}: ${c}`);
out.push('', `Build and server files changed: ${buildFiles.join(', ') || 'none'}`);
out.push('', 'Services (PROGETTO.md):');
if (!report.services.length) out.push('  none declared');
for (const s of report.services) out.push(`  ${s.name}: ${s.action}${s.missingFiles.length ? ` - missing ${s.missingFiles.join(', ')}` : ''}`);
out.push('', 'CI:');
if (!report.ci.available) out.push(`  ${report.ci.note}`);
else if (!report.ci.runs.length) out.push(`  no runs for ${report.ci.commit}`);
else for (const r of report.ci.runs) out.push(`  ${r.name}: ${r.status} ${r.conclusion || ''}`.trimEnd());
process.stdout.write(out.join('\n') + '\n');
