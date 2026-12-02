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

// --- Which files ---------------------------------------------------------------------------
const SKIP_DIRS = new Set(['node_modules', 'dist', '.angular', '.venv', 'venv', '__pycache__', 'coverage', 'staticfiles', 'media', 'locale', '.git', '.claude', 'design', 'docs']);
const CHECKED = /\.(py|ts|html|css|scss|sh|cmd|bat|ps1)$/;
const SCRIPT = /\.(sh|cmd|bat|ps1)$/;

function git(gitArgs) {
  const result = spawnSync('git', gitArgs, { cwd: root, encoding: 'utf8' });
  return result.status === 0 ? result.stdout : '';
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(path.join(dir, entry.name), out);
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

let files = args.length ? args.map((f) => posix(path.relative(root, path.resolve(root, f)))) : all ? walk(root) : changedFiles();
files = files.filter(
  (f) =>
    CHECKED.test(f) &&
    !f.split('/').some((part) => SKIP_DIRS.has(part)) &&
    !ignorePrefixes.some((prefix) => f.startsWith(prefix)) &&
    existsSync(path.join(root, f)) &&
    statSync(path.join(root, f)).isFile(),
);

// --- Helpers -------------------------------------------------------------------------------
const findings = [];
const report = (file, line, rule, level, message) => {
  if (!skipRules.has(rule)) findings.push({ file, line, rule, level, message });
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

function checkPython(file, text) {
  const code = blankOut(text, 'py');
  checkItalianNames(file, code);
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
  if (file.startsWith('django/') && !isTest && !isCommand) {
    for (const m of code.matchAll(/^\s*print\(/gm)) {
      report(file, lineOf(code, m.index), 'G08', 'warning', 'print() left in the code: use the logger.');
    }
  }
}

function checkTypeScript(file, text) {
  const code = blankOut(text, 'ts');
  checkItalianNames(file, code);
  for (const m of text.matchAll(/(?:from|import)\s*\(?\s*['"](\.\.\/)/g)) {
    report(file, lineOf(text, m.index), 'A05', 'error', 'Relative import with ../: use the aliases (@core, @shared...).');
  }
  // A11 exception: declared in ESLint and stated in the comment at the top of the file.
  const header = text.match(/^(\s*(\/\/[^\n]*|\/\*[\s\S]*?\*\/)\s*)+/)?.[0] || '';
  const anyAllowed = /eslint-disable[^\n]*no-explicit-any/.test(text) || /\bA11\b/.test(header);
  if (!anyAllowed) {
    for (const m of code.matchAll(/(?::\s*any\b|<any>|\bas\s+any\b|any\[\])/g)) {
      report(file, lineOf(code, m.index), 'A11', 'error', '"any" is forbidden (exception only in generic components, declared in ESLint).');
    }
  }
  for (const m of text.matchAll(/(localStorage|sessionStorage)\.setItem\(\s*['"`][^'"`]*token/gi)) {
    report(file, lineOf(text, m.index), 'A15', 'error', 'Token saved in the browser storage: the frontend uses the session cookie, no tokens.');
  }
  if (!/\.spec\.ts$/.test(file)) {
    for (const m of code.matchAll(/\bconsole\.log\(/g)) {
      report(file, lineOf(code, m.index), 'G08', 'warning', 'console.log left in the code.');
    }
  }
}

function checkHtml(file, raw) {
  const text = raw.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
  for (const m of text.matchAll(/<button\b[^>]*>/gis)) {
    if (!/\btype\s*=|\[type\]|\[attr\.type\]/i.test(m[0])) {
      report(file, lineOf(text, m.index), 'A09', 'error', '<button> without an explicit type.');
    }
  }
  if (/(^|\/)index\.html$/.test(file)) {
    for (const m of text.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']https?:\/\//gi)) {
      report(file, lineOf(text, m.index), 'I02', 'error', 'External script in index.html: third-party scripts are added by core/consent/.');
    }
    for (const m of text.matchAll(/<link\b[^>]*href\s*=\s*["']https?:\/\/[^"']*(jsdelivr|cdnjs|unpkg|bootstrap-icons)[^"']*["']/gi)) {
      report(file, lineOf(text, m.index), 'C06', 'error', 'Library from a CDN in index.html: install it with npm and import it in styles.css.');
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

for (const file of files) {
  const text = readFileSync(path.join(root, file), 'utf8');
  if (SCRIPT.test(file)) checkTranslationScript(file, text);
  else if (file.endsWith('.py')) checkPython(file, text);
  else if (file.endsWith('.ts')) checkTypeScript(file, text);
  else if (file.endsWith('.html')) checkHtml(file, text);
  else checkStyles(file, text);
}

// --- Output --------------------------------------------------------------------------------
findings.sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1) || a.file.localeCompare(b.file) || a.line - b.line);
const errors = findings.filter((f) => f.level === 'error').length;
if (json) {
  process.stdout.write(JSON.stringify({ checked: files.length, errors, warnings: findings.length - errors, findings }, null, 2) + '\n');
} else {
  for (const f of findings) process.stdout.write(`${f.level === 'error' ? 'ERROR' : 'warn '} ${f.file}:${f.line} [${f.rule}] ${f.message}\n`);
  process.stdout.write(`check-rules: ${files.length} files checked, ${errors} errors, ${findings.length - errors} warnings\n`);
}
process.exit(errors ? 1 : 0);
