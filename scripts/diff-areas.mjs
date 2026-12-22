// Files changed in an FMC project, grouped by the review areas of /fmc:verifica (Strumenti X06).
// The verification launches one reviewer per area with files: this script makes the grouping,
// so the main session neither lists nor sorts hundreds of paths by itself.
//
// Usage (from the project root):
//   node diff-areas.mjs              uncommitted changes
//   node diff-areas.mjs main         everything since the current branch left main, plus uncommitted changes
// The argument is the BASE: the branch checked is always the current one (HEAD). The first line of
// the report is the range of commits checked; with 0 commits the argument was probably the branch
// to check instead of its base, and the report says so.
//   node diff-areas.mjs rilascio     everything since the last release-* tag
//   add --from <commit> to review only the commits after a previous verification; --json for details
// Exit codes: 0 report written, 2 not a git repository or unknown ref.

import { run, toPosix } from './lib.mjs';

const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : '');
const json = args.includes('--json');
const ref = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--from') || '';
const git = (...a) => run('git', a, { cwd: process.cwd() });

if (!git('rev-parse', '--git-dir').ok) {
  process.stdout.write('diff-areas: not a git repository.\n');
  process.exit(2);
}

/** Same areas and rules as the table in skills/verifica/SKILL.md: keep them in step. */
const AREAS = [
  {
    name: 'Modelli e migrazioni',
    match: /(^|\/)(models|choices|managers|signals)\.py$|\/migrations\/.+\.py$/,
    rules: 'django.md (Modelli, App e dipendenze, Migrazioni), D28 di workflow.md, D29',
  },
  {
    name: 'API',
    match: /^django\/.*\/api\/|(^|\/)(serializers|views|permissions|urls|viewsets)\.py$/,
    rules: 'django.md (API), auth.md, tabella dei permessi di docs/permessi.md',
  },
  {
    name: 'Log, email, file e integrazioni',
    match: /common\/logging\/|(^|\/)emails?\.py$|templates\/.*email|common\/integrations\/|apps\/system\//,
    rules: 'audit-log.md, integrations.md, django.md (Email e file)',
  },
  { name: 'Componenti Angular', match: /^angular\/src\/app\/.+\.(ts|html)$/, rules: 'angular.md, ui.md, shared-code.md' },
  { name: 'Stili e grafica', match: /\.(css|scss)$/, rules: 'styles.md, ui.md' },
  { name: 'Testi e traduzioni', match: /\/locale\/|\.(po|xlf)$/, rules: 'general.md (Lingua)' },
  {
    name: 'Configurazione e produzione',
    match: /config\/settings\/|\.env\.example$|Dockerfile|docker-entrypoint\.sh$|^deploy\/|^\.github\/|NGINX\.CONF$|\/environments\/|(^|\/)package\.json$|requirements[^/]*\.txt$/,
    rules: 'config.md, production.md, quality.md',
  },
];

function startPoint() {
  if (option('--from')) return option('--from');
  if (ref === 'rilascio') {
    const tag = git('describe', '--tags', '--abbrev=0', '--match', 'release-*');
    return tag.ok ? tag.stdout.trim() : git('rev-list', '--max-parents=0', 'HEAD').stdout.trim().split(/\r?\n/).pop();
  }
  if (ref) {
    const base = git('merge-base', ref, 'HEAD');
    if (!base.ok) {
      process.stdout.write(`diff-areas: unknown ref ${ref}.\n`);
      process.exit(2);
    }
    return base.stdout.trim();
  }
  return '';
}

const from = startPoint();
const short = (rev) => git('rev-parse', '--short', rev).stdout.trim();
const branch = git('rev-parse', '--abbrev-ref', 'HEAD').stdout.trim();
const commits = from ? Number(git('rev-list', '--count', `${from}..HEAD`).stdout.trim()) : 0;
const range = {
  base: option('--from') ? `--from ${option('--from')}` : ref || 'uncommitted changes',
  baseCommit: from ? short(from) : '',
  branch,
  head: short('HEAD'),
  commits,
};
const rangeLine = from
  ? `Range checked: ${range.baseCommit}..${range.head}, branch ${branch} since ${range.base} (base), ${commits} commit(s) plus uncommitted changes`
  : `Range checked: uncommitted changes of branch ${branch} (${range.head})`;
// The argument names the base, never the branch to check: a ref that HEAD already contains gives 0 commits.
let warning = '';
if (from && ref && ref !== 'rilascio' && !option('--from') && commits === 0) {
  warning = ref === branch
    ? `Warning: ${ref} is the base, not the branch to check: the branch checked is always the current one (${branch}), here against itself. Give its base instead, e.g. /fmc:verifica main or the std/ branch before it.`
    : `Warning: ${ref} is the base, not the branch to check, and ${branch} has no commits after it. To check ${ref}, run git switch ${ref} and then /fmc:verifica with its base (e.g. main).`;
}
const names = (res) => res.stdout.split(/\r?\n/).map((l) => toPosix(l.trim())).filter(Boolean);
const files = new Set([
  ...(from ? names(git('diff', '--name-only', `${from}..HEAD`)) : []),
  ...names(git('diff', '--name-only', 'HEAD')),
  ...names(git('ls-files', '--others', '--exclude-standard')),
]);

const areas = AREAS.map((a) => ({ name: a.name, rules: a.rules, files: [...files].filter((f) => a.match.test(f)).sort() }));
const covered = new Set(areas.flatMap((a) => a.files));
const others = [...files].filter((f) => !covered.has(f)).sort();

if (json) {
  process.stdout.write(JSON.stringify({ from: from || 'HEAD (uncommitted)', range, warning, total: files.size, areas, others }, null, 2) + '\n');
  process.exit(0);
}

const out = [rangeLine, ...(warning ? [warning] : []), `From: ${from || 'uncommitted changes'} - ${files.size} files`];
for (const a of areas.filter((x) => x.files.length)) {
  out.push('', `## ${a.name} (${a.files.length}) - regole: ${a.rules}`, ...a.files.map((f) => `  ${f}`));
}
const empty = areas.filter((a) => !a.files.length).map((a) => a.name);
if (empty.length) out.push('', `Areas without changes (no reviewer): ${empty.join(', ')}`);
if (others.length) out.push('', `Other files, no area (tests, docs...): ${others.length}`, ...others.slice(0, 40).map((f) => `  ${f}`), ...(others.length > 40 ? [`  ... ${others.length - 40} more`] : []));
process.stdout.write(out.join('\n') + '\n');
