#!/usr/bin/env node
// Fast rule check (fmc-standards X02): checks source files against the rules that a fixed
// pattern can verify, in a few seconds and without AI. Every finding carries file:line and the
// rule code. Errors make the exit code 1; warnings are only reported.
//
// Usage (from the project root, or with --root):
//   node check-rules.mjs                 files changed since HEAD (staged, unstaged, untracked)
//   node check-rules.mjs --since <ref>   files changed since a commit or tag (e.g. the last release)
//   node check-rules.mjs --all           the whole project (CI)
//   node check-rules.mjs a.py b.ts       only these files
// Options: --json (machine-readable output), --root <dir>.
// Project exceptions in .claude/fmc.json:
//   { "checkRules": { "allowWords": ["storico"], "ignore": ["django/legacy/"], "skipRules": ["S04"] } }
// skipRules is for rules a project will fix in a later phase: write the reason in PROGETTO.md.
// localtimeHelpers: the project's functions that return a datetime already in the site's time zone,
// like timezone.localtime() (e.g. ["local"] for common.utils.dates.local): D07 does not warn on
// a variable assigned from them. A comment "check-rules: ignore D07" (# or //) on the line switches
// off that rule on that line only, for the cases the script cannot follow; any rule code works.
// Long comments (G08, X49) are only a warning, and only on the files in scope (changed files,
// --since, named files): with --all they are checked only once the project declares
// { "checkRules": { "commentsStandardized": true } }, i.e. the standardization phase of the
// comments is closed.

import path from 'node:path';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

// --- Options -------------------------------------------------------------------------------
const args = process.argv.slice(2);
const option = (name) => {
  const index = args.indexOf(name);
  if (index === -1) return null;
  const value = args[index + 1];
  args.splice(index, 2);
  return value;
};
const flag = (name) => {
  const index = args.indexOf(name);
  if (index === -1) return false;
  args.splice(index, 1);
  return true;
};
const root = path.resolve(option('--root') || process.cwd());
const since = option('--since');
const all = flag('--all');
const json = flag('--json');

const posix = (p) => p.split(path.sep).join('/');
const settings = (() => {
  try {
    return JSON.parse(readFileSync(path.join(root, '.claude', 'fmc.json'), 'utf8')).checkRules || {};
  } catch {
    return {};
  }
})();
const allowWords = new Set((settings.allowWords || []).map((w) => w.toLowerCase()));
const ignorePrefixes = settings.ignore || [];
const skipRules = new Set(settings.skipRules || []);
const localtimeHelpers = (settings.localtimeHelpers || []).map((name) => String(name).split('.').pop()).filter((name) => /^\w+$/.test(name));

// --- Which files ---------------------------------------------------------------------------
const SKIP_DIRS = new Set(['node_modules', 'dist', '.angular', '.venv', 'venv', '__pycache__', 'coverage', 'staticfiles', 'media', 'locale', '.git', '.claude', 'design', 'docs']);
const CHECKED = /\.(py|ts|html|css|scss|sh|cmd|bat|ps1|xlf)$/;
const SCRIPT = /\.(sh|cmd|bat|ps1)$/;
const isWindowsFs = process.platform === 'win32';

function git(gitArgs) {
  const result = spawnSync('git', gitArgs, { cwd: root, encoding: 'utf8' });
  return result.status === 0 ? result.stdout : '';
}

/** angular/src/locale holds the XLIFF translations (G03): it is checked, Django's locale/ is not. */
function isFrontendLocale(dir) {
  return /(^|\/)src\/locale$/.test(posix(path.relative(root, dir)));
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name) || isFrontendLocale(path.join(dir, entry.name))) walk(path.join(dir, entry.name), out);
    } else if (CHECKED.test(entry.name)) {
      out.push(posix(path.relative(root, path.join(dir, entry.name))));
    }
  }
  return out;
}

function changedFiles() {
  const names = new Set();
  const add = (text) => text.split(/\r?\n/).filter(Boolean).forEach((n) => names.add(posix(n.trim())));
  if (since) {
    add(git(['diff', '--name-only', '--diff-filter=d', `${since}...HEAD`]));
  } else {
    add(git(['diff', '--name-only', '--diff-filter=d', 'HEAD']));
  }
  add(git(['ls-files', '--others', '--exclude-standard']));
  return [...names];
}

const requested = args.length ? args.map((f) => posix(path.relative(root, path.resolve(root, f)))) : all ? null : changedFiles();
let files = args.length ? args.map((f) => posix(path.relative(root, path.resolve(root, f)))) : all ? walk(root) : changedFiles();
// One entry per file: the same file named twice (twice on the command line, or with another letter
// case on Windows) would print every finding twice (B-7).
files = [...new Map(files.map((f) => [isWindowsFs ? f.toLowerCase() : f, f])).values()];
files = files.filter(
  (f) =>
    CHECKED.test(f) &&
    !f.split('/').some((part, i, parts) => SKIP_DIRS.has(part) && !(part === 'locale' && parts[i - 1] === 'src' && f.endsWith('.xlf'))) &&
    !ignorePrefixes.some((prefix) => f.startsWith(prefix)) &&
    existsSync(path.join(root, f)) &&
    statSync(path.join(root, f)).isFile(),
);

// --- Helpers -------------------------------------------------------------------------------
const findings = [];
const fileLines = new Map();
/** True when the line carries "check-rules: ignore <RULE>" for this rule. */
function ignoredOnLine(file, line, rule) {
  if (!fileLines.has(file)) {
    try {
      fileLines.set(file, readFileSync(path.join(root, file), 'utf8').split(/\r?\n/));
    } catch {
      fileLines.set(file, []);
    }
  }
  const match = (fileLines.get(file)[line - 1] || '').match(/check-rules:\s*ignore\s+([A-Z]{1,3}\d{2}(?:\s*,\s*[A-Z]{1,3}\d{2})*)/);
  return Boolean(match && match[1].split(/\s*,\s*/).includes(rule));
}
const report = (file, line, rule, level, message) => {
  if (!skipRules.has(rule) && !ignoredOnLine(file, line, rule)) findings.push({ file, line, rule, level, message });
};
const lineOf = (text, index) => text.slice(0, index).split('\n').length;

/** Replace comments and string literals with spaces, keeping line numbers. */
function blankOut(text, language) {
  const keepNewlines = (match) => match.replace(/[^\n]/g, ' ');
  const patterns =
    language === 'py'
      ? [/"""[\s\S]*?"""|'''[\s\S]*?'''/g, /[rbfuRBFU]{0,2}"(?:\\.|[^"\\\n])*"|[rbfuRBFU]{0,2}'(?:\\.|[^'\\\n])*'/g, /#[^\n]*/g]
      : [/\/\*[\s\S]*?\*\//g, /`(?:\\.|[^`\\])*`|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, /\/\/[^\n]*/g];
  return patterns.reduce((acc, pattern) => acc.replace(pattern, keepNewlines), text);
}

// Italian words that are not English words too ("data", "nome" in English contexts are left out
// on purpose: the reviewers catch what a dictionary cannot decide).
const ITALIAN = new Set(
  `cliente clienti fattura fatture preventivo preventivi contratto contratti importo importi prezzo prezzi
  scadenza scadenze utente utenti azienda aziende societa indirizzo indirizzi cognome nominativo
  descrizione totale totali sconto sconti pagamento pagamenti incasso incassi ordine ordini
  articolo articoli fornitore fornitori dipendente dipendenti attivita lavoro lavori cantiere
  documento documenti allegato allegati elenco lista tabella campo campi valore valori
  giorno giorni mese mesi anno anni settimana orario orari ora ore inizio fine
  quantita aliquota imponibile iva codice codici citta provincia regione nazione telefono cellulare
  messaggio messaggi avviso avvisi stato stati tipo tipi categoria categorie
  salva salvare elimina eliminare cancella cancellare modifica modificare aggiungi aggiungere
  nuovo nuova vecchio vecchia primo prima ultimo ultima risultato risultati ricerca cerca
  controlla verifica invia inviare carica caricare scarica scaricare calcola calcolare
  storico anagrafica anagrafiche impostazioni gestione responsabile amministratore`.split(/\s+/).filter(Boolean),
);
// Words that are also normal English identifiers and would give false positives.
for (const english of ['ora', 'fine', 'stato', 'lista', 'tipo', 'campo', 'ore']) ITALIAN.delete(english);

function identifierWords(name) {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .split(/[_\W]+/)
    .map((w) => w.toLowerCase())
    .filter(Boolean);
}

// --- Checks --------------------------------------------------------------------------------
function checkItalianNames(file, code) {
  const seen = new Set();
  for (const match of code.matchAll(/\b[A-Za-z_][A-Za-z0-9_]*\b/g)) {
    const name = match[0];
    const italian = identifierWords(name).find((w) => ITALIAN.has(w) && !allowWords.has(w));
    if (italian && !seen.has(name)) {
      seen.add(name);
      report(file, lineOf(code, match.index), 'G01', 'error', `Italian name in code: "${name}" ("${italian}"). Use English.`);
    }
  }
}

// --- D07, L30, Q27 helpers ---------------------------------------------------------------------

/**
 * L30: models registered with track_model() anywhere in django/ (their writes are logged by the
 * signals). Read once, from every Python file of the project, so a check of one changed file still
 * knows the models tracked elsewhere.
 */
let trackedModelsCache = null;
function trackedModels() {
  if (trackedModelsCache) return trackedModelsCache;
  trackedModelsCache = new Set();
  const djangoDir = path.join(root, 'django');
  if (!existsSync(djangoDir)) return trackedModelsCache;
  const pyFiles = [];
  (function collect(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name) && entry.name !== 'migrations' && entry.name !== 'tests') collect(path.join(dir, entry.name));
      } else if (entry.name.endsWith('.py')) pyFiles.push(path.join(dir, entry.name));
    }
  })(djangoDir);
  for (const file of pyFiles) {
    const code = blankOut(readFileSync(file, 'utf8'), 'py');
    for (const m of code.matchAll(/\btrack_model\(\s*[^,()]+,\s*([A-Z]\w*)\b/g)) trackedModelsCache.add(m[1]);
  }
  return trackedModelsCache;
}

/** Whether the line at `index` sits inside a `with ... bulk_operation(...)` block (L16). */
function insideBulkOperation(code, index) {
  const lines = code.slice(0, index).split('\n');
  const current = lines.pop();
  let indent = current.match(/^\s*/)[0].length;
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (!line.trim()) continue;
    const lineIndent = line.match(/^\s*/)[0].length;
    if (lineIndent < indent) {
      if (/^\s*(async\s+)?with\b[^\n]*\bbulk_operation\(/.test(line)) return true;
      // A with header on several lines, as ruff format writes it:
      //   with (
      //       transaction.atomic(),
      //       bulk_operation("crm") as counts,
      //   ):
      // the closing line is the first one met going up: read the header up to its "with".
      if (/^\s*\)[^\n]*:\s*$/.test(line)) {
        // The header starts at the first line above at the same (or lower) indent: a "with" or
        // something else (a def signature, a call), and then this is not a with header.
        let j = i - 1;
        while (j >= 0 && (!lines[j].trim() || lines[j].match(/^\s*/)[0].length > lineIndent)) j--;
        if (j >= 0 && /^\s*(async\s+)?with\b/.test(lines[j])) {
          if (/\bbulk_operation\(/.test(lines.slice(j, i + 1).join('\n'))) return true;
          i = j;
        }
      }
      if (/^\s*(def|class)\b/.test(line)) return false;
      indent = lineIndent;
    }
  }
  return false;
}

const TODAY = (() => {
  const now = new Date();
  return now.getFullYear() * 10000 + (now.getMonth() + 1) * 100 + now.getDate();
})();
/**
 * Q27: a fixed date in a test that is still in the future but before 2099. A past date stays past
 * and a 2099 one stays future; a near future one becomes past one day and the test breaks.
 */
function checkTestDates(file, text, language) {
  const comment = language === 'py' ? /^\s*#/ : /^\s*(\/\/|\*|\/\*)/;
  const lines = text.split('\n');
  // [regex, month offset]: JavaScript months in new Date()/Date.UTC() start from 0.
  const patterns =
    language === 'py'
      ? [[/['"](\d{4})-(\d{2})-(\d{2})/g, 0], [/\b(?:date|datetime)\(\s*(\d{4})\s*,\s*(\d{1,2})\s*,\s*(\d{1,2})/g, 0]]
      : [[/['"`](\d{4})-(\d{2})-(\d{2})/g, 0], [/\bnew\s+Date\(\s*(\d{4})\s*,\s*(\d{1,2})\s*,\s*(\d{1,2})/g, 1], [/\bDate\.UTC\(\s*(\d{4})\s*,\s*(\d{1,2})\s*,\s*(\d{1,2})/g, 1]];
  lines.forEach((line, i) => {
    if (comment.test(line)) return;
    const near = new Set();
    for (const [pattern, offset] of patterns) {
      for (const m of line.matchAll(pattern)) {
        const [year, month, day] = [Number(m[1]), Number(m[2]) + offset, Number(m[3])];
        const value = year * 10000 + month * 100 + day;
        if (value > TODAY && year < 2099) near.add(`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
      }
    }
    if (near.size) {
      report(file, i + 1, 'Q27', 'error', `Fixed date in a test still in the future (${[...near].sort().join(', ')}): one day it becomes past and the test breaks. Use 2099, or a date computed from today.`);
    }
  });
}

function checkPython(file, text) {
  const code = blankOut(text, 'py');
  // A migration repeats the names of the models, already checked there, and a committed one cannot
  // change (D29): G01 on migrations only reports what nobody may fix (B-6).
  if (!/(^|\/)migrations\//.test(file)) checkItalianNames(file, code);
  checkPhaseComments(file, text, 'py');
  checkLongComments(file, text, 'py');
  checkMigrationImports(file, text);
  for (const m of text.matchAll(/fields\s*=\s*['"]__all__['"]/g)) {
    report(file, lineOf(text, m.index), 'D13', 'error', 'Serializer with fields = "__all__": list the fields explicitly.');
  }
  const settingsFile = /^django\/(config\/settings\/|manage\.py$|config\/(wsgi|asgi)\.py$)/.test(file);
  if (!settingsFile) {
    for (const m of code.matchAll(/\bos\.(environ|getenv)\b/g)) {
      report(file, lineOf(code, m.index), 'E03', 'error', 'Environment read outside config/settings/: read it there with config() and use settings.<NAME>.');
    }
  }
  const isTest = /(^|\/)tests?\/|test_[^/]*\.py$/.test(file);
  const isCommand = /\/management\/commands\//.test(file);
  // Q31: a file of more than 400 lines is hard to read in one go (tests and migrations left out;
  // for TypeScript it is ESLint's max-lines). Blank lines and comment lines do not count.
  if (file.startsWith('django/') && !isTest && !/(^|\/)migrations\//.test(file)) {
    const lines = text.split('\n').filter((l) => l.trim() && !l.trim().startsWith('#')).length;
    if (lines > 400) report(file, 1, 'Q31', 'warning', `${lines} lines of code: over 400 a file is split by responsibility (Q31).`);
  }
  // D56: a test that needs PostgreSQL skips with a reason (@skipUnlessDBFeature, @skipUnless(...,
  // "reason")), so the result says "skipped". An early return on a database condition hides it.
  if (isTest) {
    for (const m of code.matchAll(/^[ \t]*if\b[^\n]*\b(connection\.(vendor|features)|DATABASES|DB_ENGINE)\b[^\n]*:[ \t]*(#[^\n]*)?\n?[ \t]*return\b/gm)) {
      report(file, lineOf(code, m.index), 'D56', 'error', 'Test skipped in silence on a database condition: use @skipUnlessDBFeature or @skipUnless(connection.vendor == "postgresql", "<reason>"), so the result shows the skip.');
    }
  }
  const isMigration = /(^|\/)migrations\//.test(file);
  if (file.startsWith('django/') && !isMigration) {
    // D07: "today" in the site's time zone, never the UTC day (tests too). The machine's clock
    // (date.today(), datetime.now()) is ruff's job: the DTZ rules of the model ruff.toml (X54).
    for (const m of code.matchAll(/\btimezone\.now\(\)\s*\.\s*(?:date\(\)|year\b|month\b|day\b)/g)) {
      report(file, lineOf(code, m.index), 'D07', 'error', `"${m[0].replace(/\s+/g, '')}": "today" is timezone.localdate() (timezone.localtime() for the current hour, month, year); timezone.now() gives the UTC day, still yesterday between midnight and 2 a.m. in Italy.`);
    }
    if (isTest) checkTestDates(file, text, 'py');
    // L30: shortcuts that skip save(), delete() and the signals of a tracked model.
    const tracked = trackedModels();
    if (!isTest && tracked.size) {
      for (const m of code.matchAll(/\b([A-Z]\w*)\.objects\.(bulk_create|bulk_update)\(/g)) {
        if (!tracked.has(m[1]) || insideBulkOperation(code, m.index)) continue;
        report(file, lineOf(code, m.index), 'L30', 'error', `${m[1]}.objects.${m[2]}() on a model tracked by track_model(): it skips save() and the signals, so the log. Save record by record, or inside bulk_operation() (L16).`);
      }
      for (const m of code.matchAll(/\b([A-Z]\w*)\.objects\b[^\n]*?\.(update|delete)\(/g)) {
        if (!tracked.has(m[1]) || insideBulkOperation(code, m.index)) continue;
        report(file, lineOf(code, m.index), 'L30', 'warning', `${m[1]} queryset .${m[2]}() on a model tracked by track_model(): it skips the signals${m[2] === 'delete' ? " and the model's delete()" : ''}. Record by record, inside bulk_operation() (L16), or with the log row written by hand (L27).`);
      }
    }
  }
  if (file.startsWith('django/') && !isTest && !isCommand) {
    // print() left in the code: ruff T201 (X54).
    // Datetimes read from the database are in UTC: year, month, day and formatting need localtime() first.
    const localFrom = ['localtime', ...localtimeHelpers].join('|');
    for (const m of code.matchAll(/\b(\w+_at)\.(strftime\(|year\b|month\b|day\b|hour\b|date\(\))/g)) {
      // A variable whose last assignment before this line comes from localtime() or a declared
      // helper already holds the local time (B-19 of bartolomeo).
      const before = code.slice(0, m.index);
      const assignments = [...before.matchAll(new RegExp(`(?:^|[^\\w])${m[1]}\\s*=(?!=)\\s*([^\\n]*)`, 'g'))];
      const last = assignments.at(-1);
      if (last && new RegExp(`^(?:[\\w.]+\\.)?(?:${localFrom})\\(`).test(last[1].trim())) continue;
      report(file, lineOf(code, m.index), 'D07', 'warning', 'Datetime read in UTC: wrap it in timezone.localtime() before .year/.month/.day/.hour/.date()/.strftime().');
    }
  }
}

/** The text between the parenthesis at `open` and its closing one (strings already blanked). */
function callBody(code, open) {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if (code[i] === '(') depth++;
    else if (code[i] === ')' && --depth === 0) return code.slice(open + 1, i);
  }
  return code.slice(open + 1);
}

// P11: a new NOT NULL column without a database default breaks the previous image, which keeps
// inserting rows without it. Only migrations that production has not got yet:
//   - changed files or --since <ref>: the migrations in that set;
//   - --all (CI): the migrations added after the commit of "- In produzione: <tag> (<commit>)" in
//     PROGETTO.md (P05); without the line, or with that commit missing from a shallow clone, P11 is
//     skipped and a note says so.
// A model created by a new migration of the same app is new too: no previous image uses it. The
// final state counts: a later AlterField with db_default or null=True (or a RemoveField) fixes an
// AddField that cannot be edited any more (D29).
const MIGRATION = /(^|\/)migrations\/\d{4}_[^/]*\.py$/;
const notes = [];
function productionMigrations() {
  const line = existsSync(path.join(root, 'PROGETTO.md')) ? readFileSync(path.join(root, 'PROGETTO.md'), 'utf8').match(/^- In produzione:\s*\S+\s*\(([0-9a-f]{7,40})\)/m) : null;
  if (!line) {
    if (!existsSync(path.join(root, 'django'))) return [];
    notes.push('P11 not checked on the whole project: PROGETTO.md has no "- In produzione: <tag> (<commit>)" line (P05). Run check-rules --since <commit in production>.');
    return [];
  }
  if (spawnSync('git', ['cat-file', '-e', `${line[1]}^{commit}`], { cwd: root }).status !== 0) {
    notes.push(`P11 not checked: commit ${line[1]} (In produzione) is not in this clone (shallow checkout? use fetch-depth: 0).`);
    return [];
  }
  const added = git(['diff', '--name-only', '--diff-filter=A', line[1], 'HEAD']).split(/\r?\n/).filter(Boolean).map(posix);
  const untracked = git(['ls-files', '--others', '--exclude-standard']).split(/\r?\n/).filter(Boolean).map(posix);
  return [...new Set([...added, ...untracked])].filter((f) => MIGRATION.test(f) && existsSync(path.join(root, f)));
}
const newMigrations = new Set(all ? productionMigrations() : files.filter((f) => MIGRATION.test(f)));
const createdModels = new Map();
for (const f of newMigrations) {
  const app = path.posix.dirname(f);
  const names = createdModels.get(app) || new Set();
  for (const m of readFileSync(path.join(root, f), 'utf8').matchAll(/migrations\.CreateModel\(\s*name\s*=\s*["'](\w+)["']/g)) names.add(m[1].toLowerCase());
  createdModels.set(app, names);
}

/** Operations on fields of one migration file, in order: { op, model, field, args, index }. */
function fieldOperations(text) {
  const code = blankOut(text, 'py');
  const ops = [];
  for (const m of code.matchAll(/migrations\.(AddField|AlterField|RemoveField|RenameField|DeleteModel)\(/g)) {
    const raw = callBody(text, m.index + m[0].length - 1);
    const model = (raw.match(/model_name\s*=\s*["'](\w+)["']/)?.[1] || (m[1] === 'DeleteModel' ? raw.match(/\bname\s*=\s*["'](\w+)["']/)?.[1] : ''))?.toLowerCase();
    const field = m[1] === 'RenameField' ? raw.match(/old_name\s*=\s*["'](\w+)["']/)?.[1] : raw.match(/\bname\s*=\s*["'](\w+)["']/)?.[1];
    const definition = raw.match(/field\s*=\s*([\w.]+)\(/);
    const args = definition ? { kind: definition[1], text: callBody(raw, definition.index + definition[0].length - 1) } : null;
    ops.push({ op: m[1], model, field, args, index: m.index });
  }
  return ops;
}
const safe = (args) => !args || /ManyToManyField|GeneratedField/.test(args.kind) || /\bnull\s*=\s*True\b/.test(args.text) || /\bdb_default\s*=/.test(args.text);

/** True when a later operation of the app fixes or removes the column (final state, not the AddField). */
function fixedLater(file, op) {
  const dir = path.posix.dirname(file);
  const later = readdirSync(path.join(root, dir)).filter((n) => /^\d{4}_.*\.py$/.test(n) && `${dir}/${n}` >= file).sort();
  let last = null;
  for (const name of later) {
    for (const o of fieldOperations(readFileSync(path.join(root, dir, name), 'utf8'))) {
      if (`${dir}/${name}` === file && o.index <= op.index) continue;
      if (o.model !== op.model || (o.op !== 'DeleteModel' && o.field !== op.field)) continue;
      last = o;
    }
  }
  if (!last) return false;
  return last.op !== 'AlterField' || safe(last.args);
}

function checkMigration(file, text) {
  if (!newMigrations.has(file)) return;
  const created = createdModels.get(path.posix.dirname(file)) || new Set();
  for (const op of fieldOperations(text)) {
    if (op.op !== 'AddField' || !op.model || !op.args || created.has(op.model) || safe(op.args)) continue;
    if (fixedLater(file, op)) continue;
    report(file, lineOf(text, op.index), 'P11', 'error', `New column ${op.model}.${op.field} is NOT NULL without a database default: the previous image cannot insert rows any more. Add db_default= (default= is only in Python) or null=True; if this migration is already committed, in a new migration with AlterField (D29).`);
  }
}

// G08: phase numbers of a plan ("fase 12") and std/ branches in comments mean nothing once the
// standardization is over. English "phase 1" is left alone: it usually names a step of an algorithm.
// Committed migrations stay as they are (D29): only migrations not committed yet are checked.
let trackedMigrations = null;
function checkPhaseComments(file, text, language) {
  if (MIGRATION.test(file)) {
    trackedMigrations ??= new Set(git(['ls-files', '--', '*migrations/*.py']).split(/\r?\n/).filter(Boolean).map(posix));
    if (trackedMigrations.has(file)) return;
  }
  const comment = language === 'py' ? /#[^\n]*/g : /\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
  for (const m of text.matchAll(comment)) {
    const hit = m[0].match(/\b(?:fase|fasi)\s+\d+[a-z]?\b|\bstd\/\d+[\w-]*/i);
    if (hit) report(file, lineOf(text, m.index + hit.index), 'G08', 'warning', `Comment with "${hit[0]}": phase numbers and std/ branches mean nothing after the standardization. Say why, not when.`);
  }
}

// G08 (X49): comments few, short, in English. Warnings only: a block of more than two comment
// lines, a comment longer than 120 characters, a Python docstring on more than one line. Left out:
// migrations, the licence header at the top, lines that only carry a tool directive (noqa, type:
// ignore, eslint, prettier, check-rules), the shebang and the coding line.
const commentsInScope = !all || settings.commentsStandardized === true;
const DIRECTIVE = /^\s*(?:#|\/\/|\/?\*)\s*(?:noqa\b|type:\s*ignore|eslint-|prettier-ignore|check-rules:|-\*-\s*coding|!)/i;
const LONG_COMMENT = 120;
const blankKeepLines = (m) => m.replace(/[^\n]/g, ' ');

function checkLongComments(file, text, language) {
  if (!commentsInScope || /(^|\/)migrations\//.test(file)) return;
  // Strings blanked, comments kept: what is left after a # or // is a real comment.
  const stringsOnly =
    language === 'py'
      ? text
          .replace(/"""[\s\S]*?"""|'''[\s\S]*?'''/g, blankKeepLines)
          .replace(/[rbfuRBFU]{0,2}"(?:\\.|[^"\\\n])*"|[rbfuRBFU]{0,2}'(?:\\.|[^'\\\n])*'/g, blankKeepLines)
      : text.replace(/`(?:\\.|[^`\\])*`|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, blankKeepLines);
  const lines = text.split('\n');
  const plain = stringsOnly.split('\n');
  const marker = language === 'py' ? '#' : '//';
  const fullComment = (i) => plain[i].trimStart().startsWith(marker) && !DIRECTIVE.test(lines[i]) && !/^\s*#!/.test(lines[i]);
  // A licence header: the first comment block of the file that names a licence or a copyright.
  const licence = (from, to) =>
    lines.slice(0, from).every((l) => !l.trim() || /^\s*#!|coding[:=]/.test(l)) && /licen[cs]e|copyright|spdx/i.test(lines.slice(from, to).join('\n'));
  const blockMessage = (n) =>
    `Comment block of ${n} lines: keep one line for a trap, an invariant or a choice that looks wrong, with the rule code; the explanation goes in docs/codice/ (G16).`;

  // Blocks of full-line comments.
  for (let i = 0; i < lines.length; ) {
    if (!fullComment(i)) {
      i += 1;
      continue;
    }
    const start = i;
    while (i < lines.length && fullComment(i)) i += 1;
    if (i - start > 2 && !licence(start, i)) report(file, start + 1, 'G08', 'warning', blockMessage(i - start));
  }
  // /* ... */ blocks over more than two lines (TypeScript).
  if (language === 'ts') {
    for (const m of stringsOnly.matchAll(/\/\*[\s\S]*?\*\//g)) {
      const span = m[0].split('\n').length;
      const first = lineOf(stringsOnly, m.index) - 1;
      if (span > 2 && !licence(first, first + span)) report(file, first + 1, 'G08', 'warning', blockMessage(span));
    }
  }
  // Single comments longer than 120 characters.
  plain.forEach((line, i) => {
    const at = line.indexOf(marker);
    if (at === -1 || DIRECTIVE.test(lines[i].slice(at))) return;
    const comment = lines[i].slice(at).trimEnd();
    if (comment.length > LONG_COMMENT) {
      report(file, i + 1, 'G08', 'warning', `Comment of ${comment.length} characters: one short line (at most ${LONG_COMMENT}); the explanation goes in docs/codice/ (G16).`);
    }
  });
  // Python docstrings on more than one line: of the module, of a class or of a function.
  if (language === 'py') {
    const opener = /^\s*[rRuU]?("""|''')/;
    const check = (i) => {
      const m = lines[i]?.match(opener);
      if (!m) return;
      const rest = lines[i].slice(lines[i].indexOf(m[1]) + 3);
      if (!rest.includes(m[1])) report(file, i + 1, 'G08', 'warning', 'Docstring on more than one line: one line at most; the explanation goes in docs/codice/ (G16).');
    };
    const firstCode = lines.findIndex((l) => l.trim() && !/^\s*#/.test(l));
    if (firstCode !== -1) check(firstCode);
    let header = false;
    lines.forEach((line, i) => {
      const codeLine = plain[i].replace(/#.*$/, '');
      if (/^\s*(async\s+def|def|class)\b/.test(codeLine)) header = true;
      if (header && /:\s*$/.test(codeLine)) {
        header = false;
        let next = i + 1;
        while (next < lines.length && !lines[next].trim()) next += 1;
        check(next);
      }
    });
  }
}

// D29: a migration never imports project code (models, services, constants, helpers): that code
// changes or moves, the migration must run the same from an empty database years later. Allowed:
// django.*, the standard library, dependencies, apps.get_model() for the historical models and
// functions copied into the migration. "import apps.x.validators" written by makemigrations for
// validators, upload_to and custom fields is a reference in the operations and is left alone,
// unless a function of the migration calls into that module.
// New migrations: error. Committed ones: warning, because they change only in one way (the import
// replaced with an identical copy of the function, confirmed by the user, guard.mjs).
let projectTopNames = null;
function projectModules() {
  if (projectTopNames) return projectTopNames;
  projectTopNames = new Set();
  const dir = path.join(root, 'django');
  if (existsSync(dir)) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || /^(node_modules|venv|static|media|templates|locale)$/.test(entry.name)) continue;
      if (entry.isDirectory()) projectTopNames.add(entry.name);
      else if (entry.isFile() && entry.name.endsWith('.py') && entry.name !== 'manage.py') projectTopNames.add(entry.name.slice(0, -3));
    }
  }
  return projectTopNames;
}
const isProjectModule = (module) => module.startsWith('.') || projectModules().has(module.split('.')[0]);

function checkMigrationImports(file, text) {
  if (!MIGRATION.test(file)) return;
  trackedMigrations ??= new Set(git(['ls-files', '--', '*migrations/*.py']).split(/\r?\n/).filter(Boolean).map(posix));
  const committed = trackedMigrations.has(file);
  const level = committed ? 'warning' : 'error';
  const fix = committed
    ? 'Committed migration: it keeps working only while that code stays where it is. When the app is renamed or moved, replace the import with an identical copy of the function plus a comment: the only change D29 allows, with Edit, confirmed by the user, then the database from scratch on SQLite and PostgreSQL and a D29 row in PROGETTO.md.'
    : 'Use apps.get_model() for the models and copy the function into the migration.';
  const code = blankOut(text, 'py');
  for (const m of code.matchAll(/^[ \t]*from[ \t]+([\w.]+)[ \t]+import\b/gm)) {
    if (isProjectModule(m[1])) report(file, lineOf(code, m.index), 'D29', level, `Migration imports project code (${m[1]}). ${fix}`);
  }
  // Bodies of the functions of the migration (RunPython code), outside the Migration class.
  const lines = code.split('\n');
  const bodies = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/^(?:async[ \t]+)?def[ \t]/.test(lines[i])) continue;
    let end = i + 1;
    while (end < lines.length && (lines[end].trim() === '' || /^[ \t]/.test(lines[end]))) end++;
    bodies.push(lines.slice(i, end).join('\n'));
    i = end - 1;
  }
  const body = bodies.join('\n');
  for (const m of code.matchAll(/^import[ \t]+([\w.]+)(?:[ \t]+as[ \t]+(\w+))?/gm)) {
    if (!isProjectModule(m[1])) continue;
    const name = (m[2] || m[1]).replace(/\./g, '\\.');
    if (new RegExp(`(^|[^\\w.])${name}\\.\\w`).test(body)) {
      report(file, lineOf(code, m.index), 'D29', level, `Migration runs project code (${m[1]}) inside its functions. ${fix}`);
    }
  }
}

/** The object literal around position i: from its "{" to the matching "}". */
function enclosingObject(code, i) {
  let depth = 0;
  let start = -1;
  for (let j = i; j >= 0; j--) {
    if (code[j] === '}') depth++;
    else if (code[j] === '{') {
      if (depth === 0) {
        start = j;
        break;
      }
      depth--;
    }
  }
  if (start < 0) return '';
  depth = 0;
  for (let j = start; j < code.length; j++) {
    if (code[j] === '{') depth++;
    else if (code[j] === '}' && --depth === 0) return code.slice(start, j + 1);
  }
  return code.slice(start);
}

// X02: every page has its own title. A route with a component and no children is a page.
function checkRouteTitles(file, text) {
  if (!/(^|\/)[\w.-]*routes\.ts$/.test(file)) return;
  const code = blankOut(text, 'ts').replace(/`[^`]*`/g, (m) => m.replace(/[^\n]/g, ' '));
  for (const m of code.matchAll(/\b(loadComponent|component)\s*:/g)) {
    const object = enclosingObject(code, m.index);
    // The direct keys of the object only: blank the nested objects and arrays first.
    let flat = object.slice(1, -1);
    let previous;
    do {
      previous = flat;
      flat = flat.replace(/\{[^{}]*\}|\[[^[\]]*\]/g, (n) => ' '.repeat(n.length));
    } while (flat !== previous);
    // A layout with children takes the titles of its pages; a redirect is not a page.
    if (/\b(title|redirectTo|children)\s*:/.test(flat)) continue;
    report(file, lineOf(code, m.index), 'X02', 'warning', 'Route with a page and no title: give every page its own title (title: in the route, in both languages).');
  }
}

function checkTypeScript(file, text) {
  const code = blankOut(text, 'ts');
  checkItalianNames(file, code);
  checkPhaseComments(file, text, 'ts');
  checkLongComments(file, text, 'ts');
  checkRouteTitles(file, text);
  // A05 (../ imports), A11 (any), U29 (alert, confirm, prompt) and console.log: ESLint, with the
  // model eslint.config.js (X54). checkLinterConfig() checks that the project's configuration has them.
  // D07: "today" from the one function of core/utils/dates.ts, never the UTC date of toISOString().
  const isSpec = /\.spec\.ts$/.test(file);
  for (const m of code.matchAll(/toISOString\(\)\s*\.\s*(?:slice|substring|substr)\(\s*0\s*,\s*(?:7|10)\s*\)|toISOString\(\)\s*\.\s*split\(/g)) {
    report(file, lineOf(code, m.index), 'D07', 'error', 'Calendar date from toISOString(): it is the UTC date, still yesterday between midnight and 2 a.m. in Italy. Use the date functions of core/utils/dates.ts.');
  }
  if (!isSpec && !/(^|\/)core\/utils\/dates\.ts$/.test(file)) {
    for (const m of code.matchAll(/\bnew\s+Date\(\s*\)/g)) {
      report(file, lineOf(code, m.index), 'D07', 'warning', 'new Date() for "today": use the functions of core/utils/dates.ts (Date.now() for an instant).');
    }
  }
  if (isSpec) checkTestDates(file, text, 'ts');
  for (const m of text.matchAll(/(localStorage|sessionStorage)\.setItem\(\s*['"`][^'"`]*token/gi)) {
    report(file, lineOf(text, m.index), 'A15', 'error', 'Token saved in the browser storage: the frontend uses the session cookie, no tokens.');
  }
  if (!/\.spec\.ts$/.test(file)) {
    // A20: trusted HTML or URLs and browser storage need a reason, written as a comment that names A20.
    const lines = text.split('\n');
    const justified = (index) => {
      const at = lineOf(code, index) - 1;
      return lines.slice(Math.max(0, at - 3), at + 1).some((l) => /\bA20\b/.test(l));
    };
    for (const m of code.matchAll(/\bbypassSecurityTrust\w+\(|\b(localStorage|sessionStorage)\./g)) {
      if (justified(m.index)) continue;
      const what = m[0].startsWith('bypass') ? m[0].slice(0, -1) : m[1];
      report(file, lineOf(code, m.index), 'A20', 'warning', `${what} without a reason: write it in a comment that names A20 (what makes it safe).`);
    }
    if (file.startsWith('angular/')) checkNativeDialogs(file, text, code);
  }
}

// U29: confirm(), alert() and prompt() are ESLint's job (no-alert, model eslint.config.js, X54).
// beforeunload is a warning only when the handler asks for a confirmation (preventDefault or
// returnValue in the lines that follow); one that only saves a draft is allowed, and the guard of
// @fmc/ui lives in node_modules, which is never checked.
function checkNativeDialogs(file, text, code) {
  // alert(), confirm() and prompt() are ESLint's job (no-alert, X54): here only beforeunload.
  // beforeunload is in a string or an event name, which blankOut removes: search the text without
  // the comments. The handler is what follows the occurrence up to the end of the call
  // (addEventListener(..., handler)) or, for a decorator (@HostListener), the method under it.
  const noComments = text.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' ')).replace(/\/\/[^\n]*/g, (c) => c.replace(/[^\n]/g, ' '));
  for (const m of noComments.matchAll(/beforeunload/g)) {
    const lineStart = noComments.lastIndexOf('\n', m.index) + 1;
    const decorator = /^\s*@HostListener\b/.test(noComments.slice(lineStart, m.index));
    let start = m.index;
    let end = noComments.length;
    let depth = 0;
    let entered = false;
    for (let i = m.index; i < noComments.length; i += 1) {
      const ch = noComments[i];
      if (ch === '(' || ch === '[' || ch === '{') {
        depth += 1;
        if (ch === '{') entered = true;
      } else if (ch === ')' || ch === ']' || ch === '}') {
        depth -= 1;
        if (depth < 0) {
          if (!decorator) { end = i; break; }
          // The decorator ends: the handler is the body of the method that follows.
          const open = noComments.indexOf('{', i);
          if (open === -1) break;
          let inner = 0;
          start = open;
          for (let j = open; j < noComments.length; j += 1) {
            if (noComments[j] === '{') inner += 1;
            else if (noComments[j] === '}' && --inner === 0) { end = j; break; }
          }
          break;
        }
        if (entered && depth === 0 && ch === '}' && !decorator) { end = i; break; }
      } else if (ch === ';' && depth === 0) { end = i; break; }
    }
    const asks = /\.preventDefault\s*\(|\breturnValue\b/.exec(noComments.slice(start, end));
    if (!asks) continue;
    const line = lineOf(noComments, start + asks.index);
    report(file, line, 'U29', 'warning', 'beforeunload that asks for a confirmation: unsaved changes go through the CanDeactivate guard of @fmc/ui (dialog of the app); only a beforeunload that asks nothing is allowed in the project.');
  }
}

function checkHtml(file, raw) {
  const text = raw.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
  // A09 (button without type): ESLint, @angular-eslint/template/button-has-type (X54).
  for (const m of text.matchAll(/<button\b[^>]*>/gis)) {
    // A disabled button (attribute or binding) that gets pointer-events back through a class.
    if (/(^|\s)(\[disabled\]|disabled)(\s*=|\s|\/?>|$)/i.test(m[0]) && /\bpointer-events-auto\b|\[style\.pointer-events\]/.test(m[0])) {
      report(file, lineOf(text, m.index), 'UI65', 'warning', UI65_MESSAGE);
    }
  }
  for (const m of text.matchAll(/\[innerHTML\]|\[outerHTML\]/gi)) {
    // The comments are blanked out in `text`: the reason is read from the raw file.
    const before = raw.slice(0, m.index).split('\n').slice(-4).join('\n');
    if (!/\bA20\b/.test(before)) {
      report(file, lineOf(text, m.index), 'A20', 'warning', `${m[0]} binding without a reason: write it in a comment that names A20.`);
    }
  }
  if (/(^|\/)index\.html$/.test(file)) {
    for (const m of text.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']https?:\/\//gi)) {
      report(file, lineOf(text, m.index), 'I02', 'error', 'External script in index.html: third-party scripts are added by core/consent/.');
    }
    for (const m of text.matchAll(/<link\b[^>]*href\s*=\s*["']https?:\/\/[^"']*(jsdelivr|cdnjs|unpkg|bootstrap-icons)[^"']*["']/gi)) {
      report(file, lineOf(text, m.index), 'C06', 'error', 'Library from a CDN in index.html: install it with npm and import it in styles.css.');
    }
    // S08: stylesheets and fonts come from the site itself, never from another domain.
    for (const m of text.matchAll(/<link\b[^>]*>/gi)) {
      const external = /\bhref\s*=\s*["'](https?:)?\/\//i.test(m[0]);
      const loads = /\brel\s*=\s*["'][^"']*\b(stylesheet|preload|preconnect|dns-prefetch)\b/i.test(m[0]);
      if (external && loads && !/(jsdelivr|cdnjs|unpkg|bootstrap-icons)/i.test(m[0])) {
        report(file, lineOf(text, m.index), 'S08', 'error', 'Stylesheet or font from another domain in index.html: keep the font files in public/fonts/ and declare them with @font-face.');
      }
    }
  }
}

function checkStyles(file, text) {
  const code = text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  const tokenFile = /(^|\/)src\/styles\.(css|scss)$|token|theme|_variables/i.test(file);
  if (!tokenFile) {
    for (const m of code.matchAll(/#[0-9a-fA-F]{3,8}\b|\b(rgb|rgba|hsl|hsla)\(/g)) {
      // A color inside a custom property definition (--name: value) is an allowed token override.
      const declarationStart = Math.max(code.lastIndexOf(';', m.index), code.lastIndexOf('{', m.index), code.lastIndexOf('}', m.index)) + 1;
      if (/^\s*--[\w-]+\s*:/.test(code.slice(declarationStart, m.index))) continue;
      report(file, lineOf(code, m.index), 'S04', 'error', `Color written directly ("${m[0]}"): use var(--brand-*) or the theme utilities.`);
    }
  }
  // Class selectors defined in a component stylesheet must have the fmc- prefix.
  if (/\/src\/app\//.test(file)) {
    const selectors = code.replace(/\{[^{}]*\}/g, (m) => '{' + m.slice(1, -1).replace(/[^\n]/g, ' ') + '}');
    for (const m of selectors.matchAll(/(^|[\s,>+~(])\.([a-zA-Z][\w-]*)/g)) {
      const name = m[2];
      if (name.startsWith('fmc-') || /^(p-|ng-|cdk-|mat-)/.test(name)) continue;
      report(file, lineOf(selectors, m.index + m[1].length), 'S02', 'warning', `Custom class ".${name}" without the fmc- prefix.`);
    }
  }
  checkDisabledPointerEvents(file, code);
}

// UI65: DaisyUI removes pointer-events from a disabled .btn. Giving them back makes the disabled
// button react to the pointer; the reason goes on a wrapper and in an sr-only text instead.
const DISABLED_SELECTOR = /:disabled\b|\[disabled\]|\.btn-disabled\b|\[aria-disabled\b/;
const POINTER_BACK = /pointer-events\s*:\s*(?!none\b)[\w-]+|\bpointer-events-auto\b/;
const UI65_MESSAGE = 'pointer-events given back to a disabled button: put the reason on a wrapper (tooltip, cursor-not-allowed) and in an sr-only text linked with aria-describedby.';

function checkDisabledPointerEvents(file, code) {
  // Innermost blocks only: with nesting (.btn { &:disabled { ... } }) the selector is the nested one.
  for (const m of code.matchAll(/([^{};]*)\{([^{}]*)\}/g)) {
    // .btn:not(:disabled) is the enabled button: drop the :not() parts first.
    if (!DISABLED_SELECTOR.test(m[1].replace(/:not\([^)]*\)/g, ''))) continue;
    const declaration = m[2].match(POINTER_BACK);
    if (!declaration) continue;
    const at = m.index + m[1].length + 1 + declaration.index;
    report(file, lineOf(code, at), 'UI65', 'warning', UI65_MESSAGE);
  }
}

/**
 * G02: the script that regenerates the .po files passes --no-location --no-obsolete on every
 * system, and exists both for Windows (.cmd, .bat, .ps1) and for Linux (.sh).
 * Without --no-location the "#: path:line" comments come back and every run changes the .po files.
 */
function checkTranslationScript(file, text) {
  const lines = text.split(/\r?\n/);
  const at = lines.findIndex((l) => /makemessages/i.test(l) && !/^\s*(#|rem\b|::)/i.test(l));
  if (at < 0) return;
  for (const option of ['--no-location', '--no-obsolete']) {
    if (!text.includes(option)) report(file, at + 1, 'G02', 'error', `makemessages without ${option}.`);
  }
  const base = file.replace(SCRIPT, '');
  const twins = file.endsWith('.sh') ? ['.cmd', '.bat', '.ps1'] : ['.sh'];
  if (!twins.some((ext) => existsSync(path.join(root, base + ext)))) {
    report(file, at + 1, 'G02', 'warning', `No ${file.endsWith('.sh') ? 'Windows' : 'Linux (.sh)'} version of this script with the same options.`);
  }
}

/**
 * G03: every unit of a translated XLIFF file has its translation. Only files with a target
 * language (XLIFF 1.2 target-language, 2.0 trgLang): the source file has no targets by design.
 */
function checkXliff(file, text) {
  if (!/target-language\s*=|trgLang\s*=/.test(text)) return;
  for (const m of text.matchAll(/<(trans-unit|unit)\b([^>]*)>([\s\S]*?)<\/\1>/g)) {
    const id = (m[2].match(/\bid\s*=\s*"([^"]*)"/) || [])[1] || '?';
    const target = m[3].match(/<target\b([^>]*)>([\s\S]*?)<\/target>|<target\b[^>]*\/>/);
    const state = target?.[1]?.match(/\bstate\s*=\s*"([^"]*)"/)?.[1] || '';
    if (!target || !(target[2] || '').trim()) {
      report(file, lineOf(text, m.index), 'G03', 'error', `Unit "${id}" without a translation.`);
    } else if (/^(new|needs-translation|initial)$/.test(state)) {
      report(file, lineOf(text, m.index), 'G03', 'error', `Unit "${id}" not translated yet (state="${state}").`);
    }
  }
}

for (const file of files) {
  const text = readFileSync(path.join(root, file), 'utf8');
  if (SCRIPT.test(file)) checkTranslationScript(file, text);
  else if (file.endsWith('.xlf')) checkXliff(file, text);
  else if (file.endsWith('.py')) {
    checkPython(file, text);
    checkMigration(file, text);
  }
  else if (file.endsWith('.ts')) checkTypeScript(file, text);
  else if (file.endsWith('.html')) checkHtml(file, text);
  else checkStyles(file, text);
}

// P20 (X51): deploy/schedule.yml, the backups and periodic maintenance the site declares. Checked
// with --all, or when the file or a management command is in scope. The file uses a small part of
// YAML (block mappings and lists, [a, b] and {k: v} on one line, quoted or plain scalars, comments):
// the parser below accepts only that, so anything else is reported as not valid.
const SCHEDULE = 'deploy/schedule.yml';
const BACKUP_WINDOW = [60, 180]; // 01:00-02:59, minutes after midnight, end excluded
const SCHEDULE_NAME_MAX = 40; // "task-<site>-<name>" on the server

/** Scalar of the YAML subset: quoted string, integer, or plain string. */
function yamlScalar(raw, lineNo) {
  const text = raw.trim();
  if (text === '') return null;
  const quoted = text.match(/^"((?:\\.|[^"\\])*)"$/) || text.match(/^'((?:''|[^'])*)'$/);
  if (quoted) return text[0] === '"' ? quoted[1].replace(/\\(.)/g, '$1') : quoted[1].replace(/''/g, "'");
  if (/^["']/.test(text)) throw new Error(`line ${lineNo}: unterminated quoted string`);
  if (/^[&*!|>%@`]/.test(text)) throw new Error(`line ${lineNo}: "${text}" uses YAML features outside the format of P20`);
  if (/^-?\d+$/.test(text)) return Number(text);
  if (/^(true|false|null|~)$/i.test(text)) return text.toLowerCase() === 'true' ? true : text.toLowerCase() === 'false' ? false : null;
  return text;
}

/** Value after "key:" or "- ": flow list, flow mapping or scalar (one level, one line). */
function yamlInline(raw, lineNo) {
  const text = raw.trim();
  const flow = text.match(/^\[(.*)\]$/) || text.match(/^\{(.*)\}$/);
  if (flow) {
    const parts = flow[1].trim() === '' ? [] : flow[1].split(',');
    if (text[0] === '[') return parts.map((part) => yamlScalar(part, lineNo));
    const map = {};
    for (const part of parts) {
      const m = part.match(/^\s*([A-Za-z_][\w-]*)\s*:\s*(.*)$/);
      if (!m) throw new Error(`line ${lineNo}: "${part.trim()}" is not "key: value"`);
      if (m[1] in map) throw new Error(`line ${lineNo}: key "${m[1]}" repeated`);
      map[m[1]] = yamlScalar(m[2], lineNo);
    }
    return map;
  }
  if (/^[[{]/.test(text)) throw new Error(`line ${lineNo}: flow collection not closed on the same line`);
  return yamlScalar(text, lineNo);
}

/** Removes a comment that starts with " #" outside quotes. */
function stripYamlComment(line) {
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === '\\' && quote === '"') i++;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '#' && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i);
  }
  return line;
}

/**
 * Parses the YAML subset of schedule.yml. Returns { value, lines } where lines maps a path such as
 * "tasks.0.cron" to its line number; throws an Error with the line on anything else.
 */
function parseScheduleYaml(text) {
  const rows = [];
  text.split(/\r?\n/).forEach((raw, index) => {
    if (/^\s*\t/.test(raw)) throw new Error(`line ${index + 1}: tab in the indentation`);
    const line = stripYamlComment(raw).replace(/\s+$/, '');
    if (line.trim() === '' || line.trim() === '---') return;
    rows.push({ indent: line.length - line.trimStart().length, text: line.trim(), no: index + 1 });
  });
  const lines = new Map();
  let i = 0;
  function block(indent, where) {
    const row = rows[i];
    return row.text === '-' || row.text.startsWith('- ') ? list(indent, where) : mapping(indent, where);
  }
  function mapping(indent, where) {
    const map = {};
    while (i < rows.length && rows[i].indent === indent && !(rows[i].text === '-' || rows[i].text.startsWith('- '))) {
      const row = rows[i];
      const m = row.text.match(/^([A-Za-z_][\w-]*)\s*:(?:\s+(.*))?$/);
      if (!m) throw new Error(`line ${row.no}: "${row.text}" is not "key: value"`);
      if (m[1] in map) throw new Error(`line ${row.no}: key "${m[1]}" repeated`);
      const path = where ? `${where}.${m[1]}` : m[1];
      lines.set(path, row.no);
      i++;
      if (m[2] !== undefined && m[2] !== '') map[m[1]] = yamlInline(m[2], row.no);
      else if (i < rows.length && (rows[i].indent > indent || (rows[i].indent === indent && (rows[i].text === '-' || rows[i].text.startsWith('- '))))) map[m[1]] = block(rows[i].indent, path);
      else map[m[1]] = null;
    }
    if (i < rows.length && rows[i].indent > indent) throw new Error(`line ${rows[i].no}: unexpected indentation`);
    return map;
  }
  function list(indent, where) {
    const items = [];
    while (i < rows.length && rows[i].indent === indent && (rows[i].text === '-' || rows[i].text.startsWith('- '))) {
      const row = rows[i];
      const path = `${where}.${items.length}`;
      lines.set(path, row.no);
      const rest = row.text.slice(1).trimStart();
      if (rest === '') {
        i++;
        items.push(i < rows.length && rows[i].indent > indent ? block(rows[i].indent, path) : null);
      } else if (/^[A-Za-z_][\w-]*\s*:(\s|$)/.test(rest)) {
        // "- key: value" opens a mapping whose keys line up with "key".
        rows[i] = { indent: indent + (row.text.length - rest.length), text: rest, no: row.no };
        items.push(mapping(rows[i].indent, path));
      } else {
        i++;
        items.push(yamlInline(rest, row.no));
      }
    }
    if (i < rows.length && rows[i].indent > indent) throw new Error(`line ${rows[i].no}: unexpected indentation`);
    return items;
  }
  if (!rows.length) return { value: null, lines };
  if (rows[0].indent !== 0) throw new Error(`line ${rows[0].no}: the file must start at column 1`);
  const value = block(0, '');
  if (i < rows.length) throw new Error(`line ${rows[i].no}: unexpected content`);
  return { value, lines };
}

/** Values of one cron field (minutes 0-59, hours 0-23), or null when it uses names. */
function cronValues(field, min, max) {
  const out = new Set();
  for (const part of field.split(',')) {
    const m = part.match(/^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/);
    if (!m) return null;
    const step = m[2] ? Number(m[2]) : 1;
    const [from, to] = m[1] === '*' ? [min, max] : m[1].includes('-') ? m[1].split('-').map(Number) : [Number(m[1]), m[2] ? max : Number(m[1])];
    if (from < min || to > max || from > to || step < 1) return null;
    for (let v = from; v <= to; v += step) out.add(v);
  }
  return out;
}

/** Management commands of the project: management/commands/<name>.py under django/. */
function managementCommands() {
  const found = new Set();
  const stack = [path.join(root, 'django')];
  while (stack.length) {
    const dir = stack.pop();
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (SKIP_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      if (entry.name === 'commands' && path.basename(dir) === 'management') {
        for (const f of readdirSync(full)) if (/^[a-z]\w*\.py$/.test(f)) found.add(f.slice(0, -3));
      } else stack.push(full);
    }
  }
  return found;
}

/** Name of the site on the server (~/sites/<site>/): PROGETTO.md "- Sito sul server:", else the folder name without website_. */
function scheduleSiteName() {
  const progetto = path.join(root, 'PROGETTO.md');
  const line = existsSync(progetto) && readFileSync(progetto, 'utf8').match(/^- Sito sul server:\s*`?([a-z0-9][a-z0-9_-]*)`?/m);
  return line ? { name: line[1], declared: true } : { name: path.basename(root).replace(/^website_/, ''), declared: false };
}

function checkSchedule() {
  const file = path.join(root, SCHEDULE);
  if (!existsSync(file)) {
    if (existsSync(path.join(root, 'django', 'manage.py'))) {
      report(SCHEDULE, 1, 'P20', 'warning', 'Missing: every site declares its backups and periodic maintenance in deploy/schedule.yml (model in templates/deploy/ of the plugin).');
    }
    return;
  }
  let parsed;
  try {
    parsed = parseScheduleYaml(readFileSync(file, 'utf8'));
  } catch (error) {
    const line = Number((error.message.match(/^line (\d+)/) || [0, 1])[1]);
    report(SCHEDULE, line, 'P20', 'error', `Not valid: ${error.message.replace(/^line \d+: /, '')}.`);
    return;
  }
  const { value, lines } = parsed;
  const at = (key) => lines.get(key) || 1;
  const error = (key, message) => report(SCHEDULE, at(key), 'P20', 'error', message);
  const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  // Every section is optional: an empty file means the defaults and no tasks.
  if (value === null) return;
  if (!isMap(value)) return error('', 'The file must be a mapping with "backup" and "tasks" (both optional).');
  for (const key of Object.keys(value)) if (!['backup', 'tasks'].includes(key)) error(key, `Unknown key "${key}": only "backup" and "tasks".`);

  // backup: optional, every key optional (database: DB_NAME of site.env; paths: [www/media]; retention 7/4/12)
  const backup = value.backup;
  if (backup !== undefined && backup !== null) {
    if (!isMap(backup)) error('backup', '"backup" must be a mapping with database, paths and retention (all optional).');
    else {
      for (const key of Object.keys(backup)) if (!['database', 'paths', 'retention'].includes(key)) error(`backup.${key}`, `Unknown key "backup.${key}": only database, paths, retention.`);
      if (backup.database !== undefined && backup.database !== null && (typeof backup.database !== 'string' || !/^[A-Za-z_][\w-]*$/.test(backup.database))) {
        error('backup.database', `backup.database "${backup.database}" is not a database name ("none" when the site has no database; leave it out for DB_NAME of site.env).`);
      }
      if (backup.paths !== undefined && backup.paths !== null) {
        if (!Array.isArray(backup.paths)) error('backup.paths', 'backup.paths must be a list, e.g. [www/media].');
        else {
          for (const item of backup.paths) {
            const p = String(item ?? '');
            const bad =
              typeof item !== 'string' || p === '' ? 'is empty or not a path'
              : path.isAbsolute(p) || /^[A-Za-z]:/.test(p) || p.startsWith('/') ? 'is absolute: paths are relative to the folder of the site on the server'
              : p.split(/[\\/]/).includes('..') ? 'goes outside the folder of the site (..)'
              : p.split(/[\\/]/).some((part) => /^\.env/.test(part)) ? 'is a .env: secrets are not data of the site'
              : git(['ls-files', '--', p]).trim() ? 'is in the repository: back up only data produced by the site (usually www/media)'
              : null;
            if (bad) error('backup.paths', `backup.paths "${p}" ${bad}.`);
          }
        }
      }
      if (backup.retention !== undefined && backup.retention !== null) {
        if (!isMap(backup.retention)) error('backup.retention', 'backup.retention must be {daily: 7, weekly: 4, monthly: 12}.');
        else {
          for (const [key, n] of Object.entries(backup.retention)) {
            if (!['daily', 'weekly', 'monthly'].includes(key)) error('backup.retention', `Unknown retention "${key}": only daily, weekly, monthly.`);
            else if (!Number.isInteger(n) || n < 1) error('backup.retention', `retention.${key} must be a whole number above 0.`);
          }
        }
      }
    }
  }

  // tasks: optional
  const tasks = value.tasks;
  if (tasks === undefined || tasks === null) return;
  if (!Array.isArray(tasks)) return error('tasks', 'tasks must be a list ([] or left out when there are none).');
  const commands = managementCommands();
  const site = scheduleSiteName();
  const names = new Set();
  tasks.forEach((task, index) => {
    const where = `tasks.${index}`;
    if (!isMap(task)) return error(where, 'Every task is a mapping with name, command, cron and optionally timeout.');
    for (const key of Object.keys(task)) if (!['name', 'command', 'cron', 'timeout'].includes(key)) error(`${where}.${key}`, `Unknown key "${key}" in a task: only name, command, cron, timeout.`);
    for (const key of ['name', 'command', 'cron']) if (task[key] === undefined || task[key] === null || task[key] === '') error(where, `Task without "${key}".`);
    if (typeof task.name === 'string' || typeof task.name === 'number') {
      const name = String(task.name);
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) error(`${where}.name`, `Task name "${name}" is not kebab-case (e.g. clean-logs).`);
      if (names.has(name)) error(`${where}.name`, `Task name "${name}" repeated: names are unique in the file.`);
      names.add(name);
      const full = `task-${site.name}-${name}`;
      if (full.length > SCHEDULE_NAME_MAX) {
        error(`${where}.name`, `"${full}" is ${full.length} characters: the name on the server is at most ${SCHEDULE_NAME_MAX}${site.declared ? '' : ` (site "${site.name}" from the folder name: write "- Sito sul server: <site>" in PROGETTO.md)`}.`);
      }
    }
    if (typeof task.command === 'string') {
      const words = task.command.trim().split(/\s+/);
      const [first, ...args] = words;
      if (/^(python3?|manage\.py|django-admin|sh|bash|cmd|powershell)$/.test(first) || first.includes('/')) error(`${where}.command`, `"${task.command}": write only the management command and its arguments, as passed to manage.py.`);
      else if (!/^[a-z]\w*$/.test(first) || !commands.has(first)) error(`${where}.command`, `"${first}" is not a management command of the project (django/<app>/management/commands/${first}.py).`);
      const bad = args.filter((arg) => !/^[A-Za-z0-9_=.,:/@+-]+$/.test(arg));
      if (bad.length) error(`${where}.command`, `Argument ${bad.map((a) => `"${a}"`).join(', ')} not allowed: only letters, digits and _ = . , : / @ + - (no shell, pipes, ;, &&, quotes or variables).`);
    }
    if (typeof task.cron === 'string' || typeof task.cron === 'number') {
      const fields = String(task.cron).trim().split(/\s+/);
      if (fields.length !== 5 || fields.some((f) => !/^[\w*,/-]+$/.test(f))) error(`${where}.cron`, `cron "${task.cron}" must have 5 fields (minute hour day month weekday), Europe/Rome.`);
      else {
        const minutes = cronValues(fields[0], 0, 59);
        const hours = cronValues(fields[1], 0, 23);
        if (minutes && hours && [...hours].some((h) => [...minutes].some((m) => h * 60 + m >= BACKUP_WINDOW[0] && h * 60 + m < BACKUP_WINDOW[1]))) {
          report(SCHEDULE, at(`${where}.cron`), 'P20', 'warning', `cron "${task.cron}" runs inside the backup window 01:00-02:59: move it.`);
        }
      }
    }
    if (task.timeout !== undefined && task.timeout !== null) {
      const timeout = String(task.timeout);
      const m = timeout.match(/^(\d+)([smh])$/);
      const seconds = m ? Number(m[1]) * { s: 1, m: 60, h: 3600 }[m[2]] : NaN;
      if (!m || seconds < 60 || seconds > 6 * 3600) error(`${where}.timeout`, `timeout "${timeout}" is not valid: a number with s, m or h, from 1m to 6h (e.g. 30m).`);
    }
  });
}
// --- Linter configuration (X54) ----------------------------------------------------------------
// The checks a linter already does were moved out of this script (0.25.0): they are only made if
// the project's configuration has them. With --all, or when a configuration file is in scope.
const RUFF_CONFIG = 'django/ruff.toml';
const ESLINT_CONFIGS = ['angular/eslint.config.js', 'angular/eslint.config.mjs', 'angular/eslint.config.cjs'];

function checkLinterConfig() {
  if (existsSync(path.join(root, 'django', 'manage.py'))) {
    const text = existsSync(path.join(root, RUFF_CONFIG)) ? readFileSync(path.join(root, RUFF_CONFIG), 'utf8') : null;
    if (text === null) {
      report(RUFF_CONFIG, 1, 'D35', 'error', 'django/ruff.toml is missing: copy the model templates/django/ruff.toml of the plugin.');
    } else {
      const select = text.replace(/#[^\n]*/g, '').match(/^\s*(?:extend-)?select\s*=\s*\[([^\]]*)\]/m)?.[1] || '';
      const families = [...select.matchAll(/["']([A-Z]+\d*)["']/g)].map((m) => m[1]);
      const missing = ['N', 'DTZ', 'T20'].filter((family) => !families.includes(family) && !families.includes('ALL'));
      if (missing.length) {
        report(RUFF_CONFIG, 1, 'D35', 'error', `ruff.toml does not select ${missing.join(', ')}: check-rules no longer checks naive dates (D07), print() and names itself, add them to "select" as in the model templates/django/ruff.toml.`);
      }
    }
  }
  if (existsSync(path.join(root, 'angular', 'angular.json'))) {
    const name = ESLINT_CONFIGS.find((f) => existsSync(path.join(root, f)));
    if (!name) {
      report(ESLINT_CONFIGS[0], 1, 'Q13', 'error', 'angular/eslint.config.js is missing: copy the model templates/angular/eslint.config.js of the plugin.');
      return;
    }
    // Only the comment lines are dropped: a glob such as '**/*.ts' looks like a block comment.
    const text = readFileSync(path.join(root, name), 'utf8').replace(/^[ \t]*\/\/[^\n]*/gm, '');
    const needed = {
      'no-restricted-imports': 'A05, imports with ../',
      'no-alert': 'U29, native dialogs',
      '@angular-eslint/template/button-has-type': 'A09, buttons without type',
      '@angular-eslint/prefer-on-push-component-change-detection': 'A24, OnPush',
    };
    for (const [rule, what] of Object.entries(needed)) {
      const setting = text.match(new RegExp(`['"]${rule.replace(/[/@-]/g, '\\$&')}['"]\\s*:\\s*(\\[\\s*)?['"](\\w+)['"]`));
      // The OnPush rule is part of angular.configs.tsRecommended: only a configuration that switches it off is reported.
      if (!setting && rule.endsWith('change-detection') && /\btsRecommended\b/.test(text)) continue;
      if (!setting) {
        report(name, 1, 'Q13', 'error', `ESLint rule ${rule} is missing (${what}): check-rules no longer checks it itself, copy it from the model templates/angular/eslint.config.js.`);
      } else if (setting[2] === 'off') {
        report(name, 1, 'Q13', 'warning', `ESLint rule ${rule} is off (${what}): an exception needs its reason in PROGETTO.md.`);
      }
    }
  }
}
if (all || (requested || []).some((f) => f === RUFF_CONFIG || ESLINT_CONFIGS.includes(f))) checkLinterConfig();

// --- Object sigla of the audit log (L33) ---------------------------------------------------------
// FMC_LOG_OBJECTS in the settings gives every tracked table its two-letter siglum. One siglum has one
// meaning in the whole site: two tables with the same one would get the same log codes.
const COMMON_SIGLA = new Set(['FL', 'ML', 'AU', 'EX', 'RQ', 'DB']);
const SETTINGS_FILE = /^django\/config\/settings(\/[^/]+)?\.py$/;

function checkLogObjects() {
  const dir = path.join(root, 'django', 'config');
  if (!existsSync(dir)) return;
  for (const abs of walk(dir)) {
    const file = posix(path.relative(root, abs));
    if (!SETTINGS_FILE.test(file)) continue;
    const text = readFileSync(abs, 'utf8');
    const start = text.match(/^FMC_LOG_OBJECTS\s*(?::[^=\n]+)?=\s*\{/m);
    if (!start) continue;
    const bodyStart = start.index + start[0].length;
    const end = text.indexOf('}', bodyStart);
    const body = (end === -1 ? text.slice(bodyStart) : text.slice(bodyStart, end)).replace(/#[^\n]*/g, (m) => ' '.repeat(m.length));
    const seen = new Map();
    for (const m of body.matchAll(/["']([\w.]+)["']\s*:\s*["']([^"']*)["']/g)) {
      const [, table, siglum] = m;
      const line = lineOf(text, bodyStart + m.index);
      if (!/^[A-Z]{2}$/.test(siglum)) {
        report(file, line, 'L33', 'error', `FMC_LOG_OBJECTS: the siglum "${siglum}" of ${table} is not two capital letters.`);
      } else if (COMMON_SIGLA.has(siglum)) {
        report(file, line, 'L33', 'error', `FMC_LOG_OBJECTS: "${siglum}" (${table}) is a common siglum of the rules${siglum === 'DB' ? ', no longer used' : ''}: give the table one of its own.`);
      } else if (seen.has(siglum)) {
        report(file, line, 'L33', 'error', `FMC_LOG_OBJECTS: the siglum "${siglum}" is used by ${seen.get(siglum)} and by ${table}: one siglum, one table in the whole site.`);
      } else {
        seen.set(siglum, table);
      }
    }
  }
}
if (all || (requested || []).some((f) => SETTINGS_FILE.test(f))) checkLogObjects();

if (all || (requested || []).some((f) => f === SCHEDULE || /(^|\/)management\/commands\/[^/]+\.py$/.test(f))) checkSchedule();

// --- Shared packages (K04, X59) ------------------------------------------------------------------
// fmc-django and @fmc/ui are installed from the built file of their release, downloaded into
// vendor/ by fetch-packages.mjs: never from a URL (the repositories are treated as private) and
// never committed. With --all, or when one of the files below is in scope.
const PACKAGE_SIDES = [
  {
    side: 'django',
    name: 'fmc-django',
    pinFile: 'django/requirements.txt',
    form: './vendor/fmc_django-X.Y.Z-py3-none-any.whl',
    install: /\bpip3?\s+(?:[\w-]+\s+)*install\b/,
    url: (text) => text.split(/\r?\n/).findIndex((line) => /^\s*fmc-django\s*@\s*https?:\/\//.test(line)) + 1,
    pinned: (text) => /^\s*(?:\.\/)?vendor\/fmc_django-\d+\.\d+\.\d+-py3-none-any\.whl\s*(?:#.*)?$/m.test(text),
  },
  {
    side: 'angular',
    name: '@fmc/ui',
    pinFile: 'angular/package.json',
    form: '"@fmc/ui": "file:vendor/fmc-ui-X.Y.Z.tgz"',
    install: /\bnpm\s+(?:ci|install|i)\b/,
    url: (text) => text.split(/\r?\n/).findIndex((line) => /"@fmc\/ui"\s*:\s*"https?:\/\//.test(line)) + 1,
    pinned: (text) => /"@fmc\/ui"\s*:\s*"file:(?:\.\/)?vendor\/fmc-ui-\d+\.\d+\.\d+\.tgz"/.test(text),
  },
];
const PACKAGE_FILES = PACKAGE_SIDES.flatMap((p) => [p.pinFile, `${p.side}/Dockerfile`, `${p.side}/.dockerignore`]).concat('.gitignore', 'django/.gitignore', 'angular/.gitignore');

function checkSharedPackages() {
  for (const pkg of PACKAGE_SIDES) {
    const pinPath = path.join(root, pkg.pinFile);
    if (!existsSync(pinPath)) continue;
    const text = readFileSync(pinPath, 'utf8');
    const urlLine = pkg.url(text);
    if (urlLine) {
      report(pkg.pinFile, urlLine, 'K04', 'error', `${pkg.name} is installed from a release URL: pin the built file instead, ${pkg.form}, and download it with fetch-packages.mjs (the package repositories are treated as private).`);
      continue;
    }
    if (!pkg.pinned(text)) continue;
    const vendor = `${pkg.side}/vendor`;
    if (spawnSync('git', ['check-ignore', '-q', `${vendor}/probe.bin`], { cwd: root }).status !== 0) {
      report(pkg.pinFile, 1, 'K04', 'error', `${vendor}/ is not ignored by git: add "${vendor}/" to .gitignore (the downloaded files are never committed).`);
    }
    if (git(['ls-files', '--', vendor]).trim()) {
      report(pkg.pinFile, 1, 'K04', 'error', `files of ${vendor}/ are committed: remove them from git (git rm --cached), fetch-packages.mjs downloads them.`);
    }
    const dockerfile = `${pkg.side}/Dockerfile`;
    if (existsSync(path.join(root, dockerfile))) {
      const lines = readFileSync(path.join(root, dockerfile), 'utf8').split(/\r?\n/);
      const installAt = lines.findIndex((line) => /^\s*RUN\b/i.test(line) && pkg.install.test(line));
      const copyAt = lines.findIndex((line) => /^\s*COPY\b.*\bvendor\b/i.test(line) || /^\s*COPY\s+(?:--\S+\s+)*\.\s+\S+\s*$/i.test(line));
      if (installAt !== -1 && (copyAt === -1 || copyAt > installAt)) {
        report(dockerfile, installAt + 1, 'K04', 'error', `the image installs the dependencies before vendor/ is copied: add "COPY vendor/ vendor/" before this line (${pkg.name} is installed from ${vendor}/, with no token in the build).`);
      }
    }
    const ignoreFile = `${pkg.side}/.dockerignore`;
    if (existsSync(path.join(root, ignoreFile))) {
      const ignoreLines = readFileSync(path.join(root, ignoreFile), 'utf8').split(/\r?\n/).map((line) => line.trim());
      const at = ignoreLines.findIndex((line) => /^\/?(\*\*\/)?vendor(\/(\*\*?)?)?$/.test(line));
      if (at !== -1) report(ignoreFile, at + 1, 'K04', 'error', `vendor/ is left out of the Docker build: remove this line, the image installs ${pkg.name} from it.`);
    }
  }
}
if (all || (requested || []).some((f) => PACKAGE_FILES.includes(f))) checkSharedPackages();

// G09: only a script is executable. In fmcinfo dozens of files (CLAUDE.md, NGINX.CONF, package.json...)
// were in git with mode 100755: an executable bit on a document is noise, and on Windows it comes
// back with every copy. Executable only with a shebang or a script extension.
const SCRIPT_EXTENSION = /\.(sh|bash|cmd|bat|ps1)$/i;
function checkExecutableBits() {
  const listed = git(['ls-files', '-s', '--', ...(requested || [])]);
  for (const line of listed.split(/\r?\n/)) {
    const m = line.match(/^100755 \S+ \d+\t(.+)$/);
    if (!m) continue;
    const file = posix(m[1]);
    if (SCRIPT_EXTENSION.test(file) || ignorePrefixes.some((prefix) => file.startsWith(prefix)) || !existsSync(path.join(root, file))) continue;
    const head = readFileSync(path.join(root, file)).subarray(0, 2).toString('latin1');
    if (head === '#!') continue;
    report(file, 1, 'G09', 'warning', 'Executable (mode 100755) but not a script: no shebang and no script extension. Remove the bit: git update-index --chmod=-x <file>.');
  }
}
if (!requested || requested.length) checkExecutableBits();

// --- Output --------------------------------------------------------------------------------
// The same finding once, however many checks or file names led to it (B-7).
const unique = new Map(findings.map((f) => [`${isWindowsFs ? f.file.toLowerCase() : f.file}:${f.line}:${f.rule}:${f.message}`, f]));
findings.splice(0, findings.length, ...unique.values());
findings.sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1) || a.file.localeCompare(b.file) || a.line - b.line);
const errors = findings.filter((f) => f.level === 'error').length;
if (json) {
  process.stdout.write(JSON.stringify({ checked: files.length, errors, warnings: findings.length - errors, findings, notes }, null, 2) + '\n');
} else {
  for (const f of findings) process.stdout.write(`${f.level === 'error' ? 'ERROR' : 'warn '} ${f.file}:${f.line} [${f.rule}] ${f.message}\n`);
  for (const n of notes) process.stdout.write(`note  ${n}\n`);
  process.stdout.write(`check-rules: ${files.length} files checked, ${errors} errors, ${findings.length - errors} warnings${notes.length ? `, ${notes.length} notes` : ''}\n`);
}
// A write to a pipe is asynchronous on Linux and macOS: exiting right away cuts a large --json
// output at 64 KB. This script is copied alone into .claude/standards/, so no import from lib.mjs.
await new Promise((resolve) => process.stdout.write('', resolve));
process.exit(errors ? 1 : 0);
