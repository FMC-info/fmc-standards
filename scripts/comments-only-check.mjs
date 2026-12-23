#!/usr/bin/env node
// Proves that the changes between two commits touch only comments (fmc-standards G08, X53).
//
// Usage (from the project root, or with --root):
//   node comments-only-check.mjs <base> <head> [--root <project>] [--json] [--no-frontend]
//
// - Python: for every .py file changed between the two commits, the AST without docstrings must be
//   the same (ast.dump, no line numbers), with the Python of the project.
// - Frontend: when a file under angular/ changed, the production build is made at both commits, in
//   git worktrees inside a temporary folder (the working folder of the project is never touched),
//   and the compiled files must be the same, ignoring only the hashes in the file names and the
//   source maps. For a compiled CSS that differs, the rules added and removed are listed: Tailwind
//   also reads the comments, so a comment with "dropdown" brings in the CSS of DaisyUI (G08).
// - Documentation (.md, .txt, .rst) is ignored; any other changed file is a difference, because
//   nothing proves that only its comments changed. An added or removed .py file is a difference.
//
// Exit codes: 0 only comments changed, 1 some files differ (listed), 2 usage error or a build that
// fails at one of the commits.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { findPython, isWindows, run } from './lib.mjs';

const args = process.argv.slice(2);
const option = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args.splice(i, 2)[1] : undefined;
};
const flag = (name) => {
  const i = args.indexOf(name);
  if (i >= 0) args.splice(i, 1);
  return i >= 0;
};
const root = path.resolve(option('--root') || process.cwd());
const asJson = flag('--json');
const noFrontend = flag('--no-frontend');
const [base, head] = args;

const report = { base, head, python: 0, frontend: false, ignored: [], differences: [], error: null };

function finish(code) {
  if (asJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    const short = (rule) => (rule.length > 120 ? `${rule.slice(0, 117)}...` : rule);
    for (const d of report.differences) {
      console.log(`  ${d.file}: ${d.reason}`);
      for (const [sign, list] of [['+', d.cssAdded || []], ['-', d.cssRemoved || []]]) {
        for (const rule of list.slice(0, 20)) console.log(`      ${sign} ${short(rule)}`);
        if (list.length > 20) console.log(`      ${sign} ... and ${list.length - 20} more`);
      }
    }
    if (report.error) console.error(`comments-only-check: ${report.error}`);
    else if (report.differences.length) console.log(`comments-only-check: ${report.differences.length} file(s) differ: not only comments (G08).`);
    else console.log(`comments-only-check: only comments changed (${report.python} Python file(s)${report.frontend ? ', frontend build identical' : ''}).`);
  }
  process.exit(code);
}

function fail(message) {
  report.error = message;
  finish(2);
}

if (!base || !head || args.length > 2) fail('usage: comments-only-check.mjs <base> <head> [--root <project>] [--json] [--no-frontend]');
const git = (...a) => run('git', a, { cwd: root });
for (const commit of [base, head]) {
  if (!git('rev-parse', '--verify', '--quiet', `${commit}^{commit}`).ok) fail(`${commit} is not a commit of ${root}`);
}

// --- Changed files --------------------------------------------------------------------------
const diff = git('diff', '--name-status', '--no-renames', base, head);
if (!diff.ok) fail(`git diff failed: ${diff.output}`);
const changed = diff.stdout.split(/\r?\n/).filter(Boolean).map((line) => {
  const [status, ...rest] = line.split('\t');
  return { status: status[0], file: rest.join('\t') };
});
const python = [];
let frontendChanged = false;
for (const { status, file } of changed) {
  if (/\.(md|txt|rst)$/i.test(file)) report.ignored.push(file);
  else if (file.startsWith('angular/')) frontendChanged = true;
  else if (file.endsWith('.py')) {
    if (status === 'M') python.push(file);
    else report.differences.push({ file, reason: status === 'A' ? 'added' : status === 'D' ? 'removed' : `changed (${status})` });
  } else report.differences.push({ file, reason: 'changed, and it is neither Python nor frontend: nothing proves that only comments changed' });
}

// --- Python: AST without docstrings ---------------------------------------------------------------
const AST_CODE = [
  'import ast, json, sys',
  'def strip(tree):',
  '    for node in ast.walk(tree):',
  '        if isinstance(node, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)) and node.body:',
  '            first = node.body[0]',
  '            if isinstance(first, ast.Expr) and isinstance(first.value, ast.Constant) and isinstance(first.value.value, str):',
  '                node.body = node.body[1:] or [ast.Pass()]',
  '    return tree',
  'out = {}',
  'for name, a, b in json.load(open(sys.argv[1], encoding="utf-8")):',
  '    dumps = []',
  '    for path in (a, b):',
  '        try:',
  '            with open(path, "rb") as f:',
  '                dumps.append(ast.dump(strip(ast.parse(f.read()))))',
  '        except SyntaxError as error:',
  '            dumps.append("SyntaxError: %s (line %s)" % (error.msg, error.lineno))',
  '    out[name] = "same" if dumps[0] == dumps[1] else (dumps[1] if dumps[1].startswith("SyntaxError") else ("before: " + dumps[0] if dumps[0].startswith("SyntaxError") else "AST differs"))',
  'print("FMC-AST-JSON " + json.dumps(out))',
].join('\n');

const temp = mkdtempSync(path.join(tmpdir(), 'fmc-comments-'));
const worktrees = [];
function cleanup() {
  for (const dir of worktrees) git('worktree', 'remove', '--force', dir);
  git('worktree', 'prune');
  rmSync(temp, { recursive: true, force: true });
}
process.on('exit', cleanup);

if (python.length) {
  const pairs = python.map((file, i) => {
    const files = [base, head].map((commit, side) => {
      const shown = run('git', ['show', `${commit}:${file}`], { cwd: root, encoding: 'buffer' });
      const target = path.join(temp, `py-${i}-${side}.py`);
      writeFileSync(target, shown.stdout);
      return target;
    });
    return [file, ...files];
  });
  const list = path.join(temp, 'pairs.json');
  writeFileSync(list, JSON.stringify(pairs));
  const res = run(findPython(root), ['-c', AST_CODE, list]);
  const line = res.output.split(/\r?\n/).find((l) => l.startsWith('FMC-AST-JSON '));
  if (!line) fail(`Python could not compare the files: ${res.output.split(/\r?\n/).slice(-3).join(' ')}`);
  for (const [file, verdict] of Object.entries(JSON.parse(line.slice('FMC-AST-JSON '.length)))) {
    report.python++;
    if (verdict !== 'same') report.differences.push({ file, reason: verdict.startsWith('AST') ? 'the code changed, not only comments (AST without docstrings differs)' : `not parseable: ${verdict}` });
  }
}

// --- Frontend: production build at both commits ---------------------------------------------------
const npm = isWindows ? 'npm.cmd' : 'npm';
function build(commit, label) {
  const dir = path.join(temp, label);
  const added = git('worktree', 'add', '--detach', '--quiet', dir, commit);
  if (!added.ok) fail(`cannot check out ${commit} in a worktree: ${added.output}`);
  worktrees.push(dir);
  const angular = path.join(dir, 'angular');
  if (!existsSync(path.join(angular, 'package.json'))) fail(`no angular/package.json at ${commit}`);
  if (existsSync(path.join(angular, 'package-lock.json'))) {
    const install = run(npm, ['ci', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: angular });
    if (!install.ok) fail(`npm ci failed at ${commit}: ${install.output.split(/\r?\n/).slice(-5).join(' ')}`);
  }
  const out = path.join(temp, `out-${label}`);
  const built = run(npm, ['run', 'build', '--', '--configuration', 'production', '--source-map=false', `--output-path=${out}`], { cwd: angular });
  if (!built.ok) fail(`the production build failed at ${commit}: ${built.output.split(/\r?\n/).slice(-8).join(' ')}`);
  return out;
}

// Hashes in file names: main-ABCDEFGH.js (esbuild), main.0123456789abcdef.js (webpack).
const HASH = /-[A-Z0-9]{8}(?=\.[A-Za-z0-9]+\b)|\.[0-9a-f]{16,20}(?=\.[A-Za-z0-9]+\b)/g;
const normalizeName = (name) => name.replace(HASH, (m) => (m[0] === '-' ? '-HASH' : '.HASH'));
const normalizeContent = (text) =>
  text
    .replace(/\/\/# sourceMappingURL=\S+/g, '')
    .replace(/\/\*# sourceMappingURL=[^*]*\*\//g, '')
    .replace(HASH, (m) => (m[0] === '-' ? '-HASH' : '.HASH'));

/**
 * Rules of a CSS file, one string per rule with the at-rules around it ("@media (x) .a{b}"), for
 * the list of rules added and removed. Comments are skipped; quotes are kept as they are.
 */
function cssRules(text) {
  const rules = [];
  const stack = [];
  let buffer = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 1;
    } else if (c === '"' || c === "'") {
      const end = text.indexOf(c, i + 1);
      buffer += text.slice(i, end < 0 ? text.length : end + 1);
      i = end < 0 ? text.length : end;
    } else if (c === '{') {
      if (stack.length) stack[stack.length - 1].children = true;
      stack.push({ prelude: buffer.trim(), children: false });
      buffer = '';
    } else if (c === '}') {
      const frame = stack.pop();
      if (frame && !frame.children) {
        const around = stack.map((f) => f.prelude).join(' ');
        rules.push(`${around ? `${around} ` : ''}${frame.prelude}{${buffer.trim()}}`);
      }
      buffer = '';
    } else buffer += c;
  }
  return rules;
}

/** Rules in `after` and not in `before` (added) and the other way round (removed), counted. */
function cssDiff(before, after) {
  const count = (rules) => rules.reduce((map, r) => map.set(r, (map.get(r) || 0) + 1), new Map());
  const a = count(before.flatMap(cssRules));
  const b = count(after.flatMap(cssRules));
  const minus = (x, y) => [...x].flatMap(([rule, n]) => Array(Math.max(0, n - (y.get(rule) || 0))).fill(rule));
  return { added: minus(b, a), removed: minus(a, b) };
}

/** Compiled files of a build: normalized name -> sorted normalized contents (several chunk-HASH.js). */
function compiled(out) {
  const files = new Map();
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (!entry.name.endsWith('.map')) {
        const name = normalizeName(path.relative(out, full).split(path.sep).join('/'));
        const content = readFileSync(full);
        const text = /\.(m?js|css|html|json|txt|svg|xml|webmanifest)$/i.test(entry.name) ? normalizeContent(content.toString('utf8')) : content.toString('base64');
        files.set(name, [...(files.get(name) || []), text].sort());
      }
    }
  };
  if (existsSync(out)) walk(out);
  return files;
}

if (frontendChanged && !noFrontend) {
  report.frontend = true;
  const before = compiled(build(base, 'base'));
  const after = compiled(build(head, 'head'));
  for (const name of [...new Set([...before.keys(), ...after.keys()])].sort()) {
    const a = before.get(name);
    const b = after.get(name);
    if (!a) report.differences.push({ file: `build: ${name}`, reason: 'only in the build of the second commit' });
    else if (!b) report.differences.push({ file: `build: ${name}`, reason: 'only in the build of the first commit' });
    else if (a.length !== b.length || a.some((text, i) => text !== b[i])) {
      const difference = { file: `build: ${name}`, reason: 'compiled file differs' };
      if (name.endsWith('.css')) {
        const { added, removed } = cssDiff(a, b);
        Object.assign(difference, { cssAdded: added, cssRemoved: removed });
      }
      report.differences.push(difference);
    }
  }
} else if (frontendChanged) {
  report.differences.push({ file: 'angular/', reason: 'changed, not compared (--no-frontend)' });
}

finish(report.differences.length ? 1 : 0);
