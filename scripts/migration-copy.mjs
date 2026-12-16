// D29 exception: a committed migration that imports project code may have that import replaced
// with an identical copy of the imported function (the standard Django fix when an app is renamed
// or moved). Nothing else may change: Migration class, dependencies, operations, other code and
// existing comments stay as they are. Added comment lines and imports of code outside the project
// (standard library, Django) are allowed. The copy is compared with the function as it was
// committed (HEAD, or the last commit that had the file), never with the working tree.

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { run, toPosix } from './lib.mjs';

const DEF = /^(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/;
const FROM_IMPORT = /^from\s+(\S+)\s+import\s+(.+)$/s;

/** Text with \n line ends. */
const unix = (text) => String(text ?? '').replace(/\r\n?/g, '\n');

/** The file content after the Write, Edit or MultiEdit in `input`, or null if an edit does not apply. */
export function contentAfter(oldText, input) {
  if (typeof input.content === 'string') return unix(input.content);
  const edits = input.edits || (typeof input.old_string === 'string' ? [input] : []);
  if (!edits.length) return null;
  let text = unix(oldText);
  for (const edit of edits) {
    const from = unix(edit.old_string);
    const to = unix(edit.new_string);
    if (!from || !text.includes(from)) return null;
    text = edit.replace_all ? text.split(from).join(to) : text.replace(from, () => to);
  }
  return text;
}

/**
 * Top-level statements of a Python file: one entry per line, except imports, which are joined
 * into one entry (parentheses and backslash continuations).
 */
function statements(text) {
  const lines = unix(text).split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const first = i;
    let line = lines[i];
    if (/^(from|import)\s/.test(line)) {
      let joined = line;
      while ((/\($/.test(joined.replace(/#.*$/, '').trim()) || (joined.includes('(') && !joined.includes(')')) || /\\$/.test(joined)) && i + 1 < lines.length) {
        joined = `${joined.replace(/\\$/, '')} ${lines[++i].trim()}`;
      }
      line = joined;
    }
    out.push({ line: line.replace(/\s+$/, ''), first });
  }
  return out;
}

/** {module, names: [{name, alias}]} of a "from X import ..." statement, or null. */
function parseFromImport(line) {
  const m = line.replace(/#.*$/, '').trim().match(FROM_IMPORT);
  if (!m) return null;
  const names = m[2].replace(/[()]/g, '').split(',').map((part) => part.trim()).filter(Boolean).map((part) => {
    const [name, alias] = part.split(/\s+as\s+/);
    return { name: name.trim(), alias: (alias || name).trim() };
  });
  return { module: m[1], names };
}

/** Canonical text of a from-import with the given names (same text however it was wrapped). */
const fromImportText = (module, names) => `from ${module} import ${names.map((n) => (n.alias === n.name ? n.name : `${n.name} as ${n.alias}`)).join(', ')}`;

/** Canonical text of a statement: imports rewritten in one form, other lines as they are. */
function canonical(line) {
  const parsed = parseFromImport(line);
  return parsed ? fromImportText(parsed.module, parsed.names) : line;
}

/** Top-level function blocks of a file: name -> {start, end, text} (decorators included). */
function functionBlocks(text) {
  const lines = unix(text).split('\n');
  const blocks = new Map();
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(DEF);
    if (!m) continue;
    let start = i;
    while (start > 0 && /^@/.test(lines[start - 1])) start--;
    let end = i + 1;
    // The block ends at the next line that starts at column 0 (code or comment).
    while (end < lines.length && (lines[end].trim() === '' || /^\s/.test(lines[end]))) end++;
    while (end > i + 1 && lines[end - 1].trim() === '') end--;
    blocks.set(m[1], { start, end, text: lines.slice(start, end).map((l) => l.replace(/\s+$/, '')).join('\n') });
  }
  return blocks;
}

/**
 * Committed text of the module a migration imports, or null when it is not project code.
 * `module` is dotted (apps.storico.models) or relative (..models).
 */
function committedSource(root, migrationFile, module) {
  // Paths are taken relative to the project folder and resolved by git (HEAD:./path), never
  // compared with git rev-parse --show-toplevel: on Windows the same folder can come back with
  // short (RUNNER~1) and long names, so the two spellings would not match.
  const project = path.resolve(root);
  const inside = (p) => {
    const rel = path.relative(project, p);
    return !rel.startsWith('..') && !path.isAbsolute(rel);
  };
  const migrationDir = path.dirname(path.resolve(project, migrationFile));
  const parts = module.replace(/^\.+/, '').split('.').filter(Boolean);
  const bases = [];
  if (module.startsWith('.')) {
    let base = migrationDir;
    for (let dots = module.match(/^\.+/)[0].length; dots > 1; dots--) base = path.dirname(base);
    bases.push(base);
  } else {
    // Absolute import: relative to the folder that holds the project's top packages (django/).
    for (let dir = migrationDir; inside(dir); dir = path.dirname(dir)) {
      bases.push(dir);
      if (dir === project || dir === path.dirname(dir)) break;
    }
  }
  for (const base of bases) {
    for (const candidate of [path.join(base, ...parts) + '.py', path.join(base, ...parts, '__init__.py')]) {
      if (!inside(candidate)) continue;
      const rel = toPosix(path.relative(project, candidate));
      const atHead = run('git', ['show', `HEAD:./${rel}`], { cwd: project });
      if (atHead.ok) return { text: atHead.stdout, where: `${rel} (HEAD)` };
      // Moved or deleted since: the last commit that still had it.
      const last = run('git', ['log', '-1', '--format=%H', '--', rel], { cwd: project });
      const sha = last.ok ? last.output.trim() : '';
      if (sha) {
        for (const rev of [sha, `${sha}^`]) {
          const old = run('git', ['show', `${rev}:./${rel}`], { cwd: project });
          if (old.ok) return { text: old.stdout, where: `${rel} (${rev.slice(0, 7)}${rev.endsWith('^') ? '^' : ''})` };
        }
      }
      // A project module that was never committed cannot be the one a committed migration used.
      if (existsSync(candidate)) return { text: null, where: rel };
    }
  }
  return null;
}

/**
 * Check a change to a committed migration against the D29 exception.
 * Returns {ok: true, copies: [{name, module, where}]} or {ok: false, why}.
 */
export function checkImportCopy(root, file, input) {
  let oldText;
  try {
    oldText = unix(readFileSync(path.resolve(root, file), 'utf8'));
  } catch {
    return { ok: false, why: 'the migration cannot be read' };
  }
  const newText = contentAfter(oldText, input);
  if (newText === null) return { ok: false, why: 'the edit does not apply to the file' };

  const oldStatements = statements(oldText);
  const newStatements = statements(newText);
  const oldBlocks = functionBlocks(oldText);
  const newBlocks = functionBlocks(newText);

  // Names that the old file imports from project code: alias -> {module, name, source}.
  const projectImports = new Map();
  const sourceCache = new Map();
  const sourceOf = (module) => {
    if (!sourceCache.has(module)) sourceCache.set(module, committedSource(root, file, module));
    return sourceCache.get(module);
  };
  for (const { line } of oldStatements) {
    const parsed = parseFromImport(line);
    if (!parsed || !sourceOf(parsed.module)) continue;
    for (const n of parsed.names) projectImports.set(n.alias, { module: parsed.module, name: n.name });
  }

  // Functions added by the change: each must replace one of those imports.
  const added = [...newBlocks.keys()].filter((name) => !oldBlocks.has(name));
  if (!added.length) return { ok: false, why: 'the change does not replace an import with a copy of the function' };
  const copies = [];
  for (const name of added) {
    const imported = projectImports.get(name);
    if (!imported) return { ok: false, why: `${name}() is not a function the migration imported from project code` };
    if (imported.name !== name) return { ok: false, why: `${name} was imported under another name: copy it with its own name` };
    const source = sourceOf(imported.module);
    if (!source.text) return { ok: false, why: `${source.where} was never committed: there is no committed version to compare with` };
    const original = functionBlocks(source.text).get(name);
    if (!original) return { ok: false, why: `${name}() is not a top-level function of ${source.where}` };
    if (original.text !== newBlocks.get(name).text) return { ok: false, why: `${name}() is not an identical copy of the function in ${source.where}` };
    copies.push({ name, module: imported.module, where: source.where });
  }
  const copied = new Set(copies.map((c) => c.name));

  // The old file without the copied names in its imports.
  const expected = [];
  for (const { line } of oldStatements) {
    if (line.trim() === '') continue;
    const parsed = parseFromImport(line);
    if (parsed && sourceOf(parsed.module) && parsed.names.some((n) => copied.has(n.alias))) {
      const rest = parsed.names.filter((n) => !copied.has(n.alias));
      if (rest.length) expected.push(fromImportText(parsed.module, rest));
      continue;
    }
    expected.push(canonical(line));
  }

  // The new file without the copied functions, the added comment lines and the added imports
  // of code outside the project.
  const inCopy = new Set();
  for (const name of copied) {
    const block = newBlocks.get(name);
    for (let i = block.start; i < block.end; i++) inCopy.add(i);
  }
  const oldComments = oldStatements.map((s) => s.line.trim()).filter((l) => l.startsWith('#'));
  const actual = [];
  for (const { line, first } of newStatements) {
    if (inCopy.has(first) || line.trim() === '') continue;
    const trimmed = line.trim();
    if (trimmed.startsWith('#')) {
      const k = oldComments.indexOf(trimmed);
      if (k === -1) continue; // an added comment
      oldComments.splice(k, 1);
      actual.push(line);
      continue;
    }
    if (/^(from|import)\s/.test(line) && !expected.includes(canonical(line)) && !oldStatements.some((s) => canonical(s.line) === canonical(line))) {
      const parsed = parseFromImport(line);
      const module = parsed ? parsed.module : line.replace(/^import\s+/, '').split(/[\s,]/)[0];
      if (sourceOf(module)) return { ok: false, why: `the change adds an import of project code (${module})` };
      continue; // an added import from the standard library or a dependency
    }
    actual.push(canonical(line));
  }
  if (expected.length !== actual.length || expected.some((line, i) => line !== actual[i])) {
    const i = expected.findIndex((line, k) => line !== actual[k]);
    const where = i === -1 ? '' : `: "${(expected[i] ?? actual[i] ?? '').slice(0, 60)}"`;
    return { ok: false, why: `the change touches more than the import${where}` };
  }
  return { ok: true, copies };
}

