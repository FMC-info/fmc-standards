// Brings the plugin rules into a project's .claude/standards/ (Strumenti X07), for /fmc:aggiorna-standard.
// Without --apply it only reports what would change; with --apply it copies the rule files, VERSION
// check-rules.mjs, check-production.mjs and fetch-packages.mjs, removes rule files the plugin no longer has, and adds the missing
// permissions.allow and permissions.deny entries to .claude/settings.json without touching the others. It also replaces
// an old version number written in CLAUDE.md ("copia di fmc-standards 0.7.3"), which went stale at
// every update, with a pointer to .claude/standards/VERSION.
//
// Usage (from the project root): node sync-standards.mjs [--apply] [--json]
// Exit codes: 0 already up to date or applied, 1 changes pending (report only), 2 not an FMC project.

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { readJson } from './lib.mjs';

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const json = args.includes('--json');
const root = process.cwd();
const plugin = process.env.CLAUDE_PLUGIN_ROOT || path.resolve(import.meta.dirname, '..');
const target = path.join(root, '.claude', 'standards');

if (!existsSync(target) && !apply) {
  process.stdout.write('sync-standards: no .claude/standards/ here. Run it from the project root (or /fmc:standardizza first).\n');
  process.exit(2);
}

const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : null);
const lines = (text) => (text === null ? 0 : text.split(/\r?\n/).length);

// Plugin files that a project keeps as copies: every rule of the code (rules/), the instructions for
// Claude (process/, kept apart in the plugin and copied next to the rules), the version, the two
// checks used by the CI and the download of the shared packages (K04).
const sources = [
  ...['rules', 'process'].flatMap((dir) => readdirSync(path.join(plugin, dir)).filter((f) => f.endsWith('.md')).map((f) => ({ name: f, from: path.join(plugin, dir, f) }))),
  { name: 'VERSION', from: path.join(plugin, 'rules', 'VERSION') },
  { name: 'check-rules.mjs', from: path.join(plugin, 'scripts', 'check-rules.mjs') },
  { name: 'check-production.mjs', from: path.join(plugin, 'scripts', 'check-production.mjs') },
  { name: 'fetch-packages.mjs', from: path.join(plugin, 'scripts', 'fetch-packages.mjs') },
];

const files = sources.map(({ name, from }) => {
  const now = read(path.join(target, name));
  const next = read(from);
  const status = now === null ? 'new' : now === next ? 'same' : 'changed';
  return { name, from, status, linesBefore: lines(now), linesAfter: lines(next) };
});
const known = new Set(sources.map((s) => s.name));
const obsolete = existsSync(target) ? readdirSync(target).filter((f) => f.endsWith('.md') && !known.has(f)) : [];

// Read deny rules that keep Claude away from the real .env (H08), and the allow rules of the
// commands of the workflow (X44: plugin scripts, manage.py test/makemigrations/migrate, ruff,
// npm run, git add/commit, gh run list/view): added if missing, the project's own rules kept.
const settingsFile = path.join(root, '.claude', 'settings.json');
const settings = readJson(settingsFile, {});
const template = readJson(path.join(plugin, 'templates', 'claude-settings.json'), {}).permissions || {};
const haveDeny = settings.permissions?.deny || [];
const missingDeny = (template.deny || []).filter((rule) => !haveDeny.includes(rule));
const haveAllow = settings.permissions?.allow || [];
const missingAllow = (template.allow || []).filter((rule) => !haveAllow.includes(rule));

// CLAUDE.md of projects standardized before 0.10: the version was written in the text.
const claudeFile = path.join(root, 'CLAUDE.md');
const STALE_VERSION = /\(copia di fmc-standards \d+\.\d+\.\d+\)/;
const claudeText = read(claudeFile);
const staleClaude = claudeText !== null && STALE_VERSION.test(claudeText);

const versionBefore = (read(path.join(target, 'VERSION')) || 'none').trim();
const versionAfter = (read(path.join(plugin, 'rules', 'VERSION')) || '?').trim();
const pending = files.some((f) => f.status !== 'same') || obsolete.length > 0 || missingDeny.length > 0 || missingAllow.length > 0 || staleClaude;

if (apply && pending) {
  mkdirSync(target, { recursive: true });
  for (const f of files.filter((x) => x.status !== 'same')) copyFileSync(f.from, path.join(target, f.name));
  for (const f of obsolete) rmSync(path.join(target, f));
  if (missingDeny.length || missingAllow.length) {
    const permissions = { ...(settings.permissions || {}) };
    if (missingAllow.length) permissions.allow = [...haveAllow, ...missingAllow];
    if (missingDeny.length) permissions.deny = [...haveDeny, ...missingDeny];
    const merged = { ...settings, permissions };
    mkdirSync(path.dirname(settingsFile), { recursive: true });
    writeFileSync(settingsFile, JSON.stringify(merged, null, 2) + '\n');
  }
  if (staleClaude) writeFileSync(claudeFile, claudeText.replace(STALE_VERSION, '(copia di fmc-standards, versione in `.claude/standards/VERSION`)'));
}

const report = { versionBefore, versionAfter, applied: apply && pending, files: files.filter((f) => f.status !== 'same').map(({ from, ...f }) => f), obsolete, missingDeny, missingAllow, staleClaude };
if (json) {
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
} else {
  const out = [`Rules: ${versionBefore} -> ${versionAfter}${report.applied ? ' (applied)' : pending ? ' (report only: add --apply to copy)' : ' (already up to date)'}`];
  for (const f of report.files) out.push(`  ${f.status.padEnd(7)} ${f.name} (${f.linesBefore} -> ${f.linesAfter} lines)`);
  for (const f of obsolete) out.push(`  removed ${f} (no longer in the plugin)`);
  if (missingDeny.length) out.push(`  .claude/settings.json: add deny ${missingDeny.join(', ')}`);
  if (missingAllow.length) out.push(`  .claude/settings.json: add ${missingAllow.length} allow rules for the commands of the workflow`);
  if (staleClaude) out.push('  CLAUDE.md: replace the old version number with a pointer to .claude/standards/VERSION');
  if (!pending) out.push('  nothing to copy');
  out.push('', 'Next: git diff -- .claude/standards/ to read what changed in each rule.');
  process.stdout.write(out.join('\n') + '\n');
}
process.exit(pending && !apply ? 1 : 0);
