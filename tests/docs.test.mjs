// Tests of code-docs.mjs, comments-only-check.mjs and diff-areas.mjs.
// Run on Linux and Windows by .github/workflows/test.yml; locally: node --test tests/docs.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { commentsProject, djangoPython, gitIn, isWindows, makeProject, runScript, scripts, write } from './helpers.mjs';

/** Create a git repository with the given files and commit them. */
const findBrowserForTest = () => {
  const env = process.env;
  return [
    path.join(env.PROGRAMFILES ?? '', 'Google/Chrome/Application/chrome.exe'),
    path.join(env['PROGRAMFILES(X86)'] ?? '', 'Google/Chrome/Application/chrome.exe'),
    path.join(env.LOCALAPPDATA ?? '', 'Google/Chrome/Application/chrome.exe'),
    path.join(env['PROGRAMFILES(X86)'] ?? '', 'Microsoft/Edge/Application/msedge.exe'),
    path.join(env.PROGRAMFILES ?? '', 'Microsoft/Edge/Application/msedge.exe'),
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  ].find((p) => p && existsSync(p));
};

test('diff-areas groups the changed files by review area', () => {
  const root = makeProject({ 'django/apps/crm/models.py': 'x = 1\n', 'README.md': 'x\n' });
  const git = (...a) => spawnSync('git', ['-c', 'user.email=t@e.x', '-c', 'user.name=t', ...a], { cwd: root, encoding: 'utf8' });
  git('branch', '-M', 'main');
  git('checkout', '-q', '-b', 'work');
  const write = (name, text) => {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    writeFileSync(path.join(root, name), text);
  };
  write('django/apps/crm/models.py', 'x = 2\n');
  write('django/apps/crm/api/serializers.py', 'y = 1\n');
  write('angular/src/app/features/admin/quotes/quotes.ts', 'export const a = 1;\n');
  write('angular/src/styles.css', 'a {}\n');
  write('django/locale/en/LC_MESSAGES/django.po', 'msgid ""\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'work');
  write('django/.env.example', 'A=1\n'); // uncommitted: counted too
  write('docs/notes.md', 'n\n');

  const res = spawnSync(process.execPath, [path.join(scripts, 'diff-areas.mjs'), 'main', '--json'], { cwd: root, encoding: 'utf8' });
  assert.equal(res.status, 0, res.stdout);
  const report = JSON.parse(res.stdout);
  const area = (name) => report.areas.find((a) => a.name === name).files;
  assert.deepEqual(area('Modelli e migrazioni'), ['django/apps/crm/models.py']);
  // Each file goes to the area of its path; files of no area are listed apart.
  assert.deepEqual(area('API'), ['django/apps/crm/api/serializers.py']);
  assert.deepEqual(area('Componenti Angular'), ['angular/src/app/features/admin/quotes/quotes.ts']);
  assert.deepEqual(area('Stili e grafica'), ['angular/src/styles.css']);
  assert.deepEqual(area('Testi e traduzioni'), ['django/locale/en/LC_MESSAGES/django.po']);
  assert.deepEqual(area('Configurazione e produzione'), ['django/.env.example']);
  assert.deepEqual(report.others, ['docs/notes.md']);
  assert.equal(spawnSync(process.execPath, [path.join(scripts, 'diff-areas.mjs'), 'no-such-branch'], { cwd: root }).status, 2);
  // The range checked comes first: the argument is the base, the branch checked is the current one.
  const head = git('rev-parse', '--short', 'HEAD').stdout.trim();
  const base = git('rev-parse', '--short', 'main').stdout.trim();
  assert.deepEqual(report.range, { base: 'main', baseCommit: base, branch: 'work', head, commits: 1 });
  assert.equal(report.warning, '');
  const text = spawnSync(process.execPath, [path.join(scripts, 'diff-areas.mjs'), 'main'], { cwd: root, encoding: 'utf8' }).stdout;
  assert.equal(text.split('\n')[0], `Range checked: ${base}..${head}, branch work since main (base), 1 commit(s) plus uncommitted changes`);
});

test('diff-areas: a branch given as the one to check instead of its base gives 0 commits and a warning (bartolomeo)', () => {
  const root = makeProject({ 'django/apps/crm/models.py': 'x = 1\n' });
  const git = (...a) => spawnSync('git', ['-c', 'user.email=t@e.x', '-c', 'user.name=t', ...a], { cwd: root, encoding: 'utf8' });
  git('branch', '-M', 'main');
  git('checkout', '-q', '-b', 'std/7-commenti');
  writeFileSync(path.join(root, 'django/apps/crm/models.py'), 'x = 2\n');
  git('commit', '-qam', 'part 7');
  // On std/7, "/fmc:verifica std/7-commenti" compares the branch with itself.
  const res = spawnSync(process.execPath, [path.join(scripts, 'diff-areas.mjs'), 'std/7-commenti'], { cwd: root, encoding: 'utf8' });
  assert.equal(res.status, 0);
  const lines = res.stdout.split('\n');
  assert.match(lines[0], /^Range checked: (\w+)\.\.\1, branch std\/7-commenti since std\/7-commenti \(base\), 0 commit\(s\)/);
  assert.equal(lines[1], 'Warning: std/7-commenti is the base, not the branch to check: the branch checked is always the current one (std/7-commenti), here against itself. Give its base instead, e.g. /fmc:verifica main or the std/ branch before it.');
  // On main, a later branch given as argument: main has no commits after it.
  git('checkout', '-q', 'main');
  const later = spawnSync(process.execPath, [path.join(scripts, 'diff-areas.mjs'), 'std/7-commenti', '--json'], { cwd: root, encoding: 'utf8' });
  assert.match(JSON.parse(later.stdout).warning, /^Warning: std\/7-commenti is the base, not the branch to check, and main has no commits after it\. To check std\/7-commenti, run git switch std\/7-commenti/);
  git('checkout', '-q', 'std/7-commenti');
  // Uncommitted changes only: the range says so.
  assert.match(spawnSync(process.execPath, [path.join(scripts, 'diff-areas.mjs')], { cwd: root, encoding: 'utf8' }).stdout, /^Range checked: uncommitted changes of branch std\/7-commenti \(\w+\)\n/);
});

const fakeManagePy = (tables) =>
  `import json\nprint("12 objects imported automatically")\nprint("FMC-TABLES-JSON " + json.dumps(${JSON.stringify(JSON.stringify(tables))} and json.loads(${JSON.stringify(JSON.stringify(tables))})))\n`;

test('code-docs builds the documentation from docs/codice/ and the db comments, never inside the project (G16, X48)', () => {
  const tables = [
    { app: 'shop', table: 'shop_customer', comment: 'Customers of the shop', fields: [
      { name: 'id', column: 'id', type: 'BigAutoField', null: false, comment: '', auto: true, related: '' },
      { name: 'name', column: 'name', type: 'CharField', null: false, comment: 'Name on the invoices', auto: false, related: '' },
      { name: 'vat', column: 'vat', type: 'CharField', null: true, comment: '', auto: false, related: '' },
    ] },
    { app: 'shop', table: 'shop_order', comment: '', fields: [
      { name: 'customer', column: 'customer_id', type: 'ForeignKey', null: false, comment: 'Who ordered', auto: false, related: 'shop_customer' },
    ] },
  ];
  const root = makeProject({
    'PROGETTO.md': '# Shop demo: fatti e deroghe\n',
    'docs/codice/02-clienti.md': '# Clienti\n\n1. primo\n2. secondo\n',
    'docs/codice/01-architettura.md': '# Architettura\n\nIl backend usa **D15** e `common/viewsets.py`.\n\n## Viste\n\n- basi\n  - pubblica\n- permessi\n\n| Base | Permesso |\n|---|---|\n| pubblica | `PublicReadOnly` |\n\n```\nclass X: <pass>\n```\n',
    'django/manage.py': fakeManagePy(tables),
  });
  const outDir = mkdtempSync(path.join(tmpdir(), 'fmc-docs-out-'));
  const html = path.join(outDir, 'docs.html');
  const res = runScript('code-docs.mjs', ['--html', html, '--json', '--tag', 'release-2026-12-19-1400'], root, { FMC_TEST_PYTHON: '' });
  assert.equal(res.status, 0, res.stdout + res.stderr);
  const report = JSON.parse(res.stdout);
  assert.deepEqual(report.chapters, ['docs/codice/01-architettura.md', 'docs/codice/02-clienti.md']);
  assert.equal(report.tables, 2);
  // The automatic primary key needs no description.
  assert.deepEqual(report.missingComments, ['shop_customer.vat', 'shop_order']);
  const page = readFileSync(html, 'utf8');
  assert.match(page, /<h1>Shop demo<\/h1>/);
  assert.match(page, /Rilascio release-2026-12-19-1400/);
  assert.ok(page.indexOf('id="c1-architettura"') < page.indexOf('id="c2-clienti"'), 'chapters in file-name order');
  assert.match(page, /<li class="l2"><a href="#c1-viste">Viste<\/a><\/li>/);
  assert.match(page, /<strong>D15<\/strong>/);
  assert.match(page, /<ul><li>basi<ul><li>pubblica<\/li><\/ul><\/li><li>permessi<\/li><\/ul>/);
  assert.match(page, /<ol><li>primo<\/li><li>secondo<\/li><\/ol>/);
  assert.match(page, /<td><code>PublicReadOnly<\/code><\/td>/);
  assert.match(page, /class X: &lt;pass&gt;/);
  assert.match(page, /ForeignKey → <code>shop_customer<\/code>/);
  assert.match(page, /Chiave primaria automatica/);

  // Never inside the project; nothing to print without docs/codice/.
  const inside = runScript('code-docs.mjs', ['--html', path.join(root, 'docs', 'x.html')], root);
  assert.equal(inside.status, 2);
  assert.match(inside.stderr, /inside the project folder/);
  assert.equal(runScript('code-docs.mjs', ['--out', path.join(root, 'x.pdf')], root).status, 2);
  const empty = makeProject({});
  const none = runScript('code-docs.mjs', ['--html', html], empty);
  assert.equal(none.status, 1);
  assert.match(none.stderr, /no chapter in docs\/codice/);
});

test('code-docs prints the PDF with Chrome or Edge, with the tables left out when the models cannot be read (X48)', { skip: (() => { try { return !findBrowserForTest(); } catch { return true; } })() && 'no Chrome or Edge on this machine' }, () => {
  const root = makeProject({ 'docs/codice/01-architettura.md': '# Architettura\n\nTesto.\n', 'django/manage.py': 'raise SystemExit("no Django here")\n' });
  const out = path.join(mkdtempSync(path.join(tmpdir(), 'fmc-docs-pdf-')), 'docs.pdf');
  const res = runScript('code-docs.mjs', ['--out', out, '--json'], root);
  assert.equal(res.status, 0, res.stdout + res.stderr);
  const report = JSON.parse(res.stdout);
  assert.equal(report.pdf, out);
  assert.equal(readFileSync(out).subarray(0, 5).toString(), '%PDF-');
  assert.match(report.warnings.join(' '), /chapter of the tables left out/);
});

test('code-docs: a many-to-many field is described by its link table, never a missing db comment (D62, X48)', { skip: djangoPython ? false : 'needs a Python with Django' }, () => {
  const models = [
    'from django.db import models',
    '',
    '',
    'class Tag(models.Model):',
    '    name = models.CharField(max_length=20, db_comment="Name of the tag")',
    '',
    '    class Meta:',
    '        db_table_comment = "Tags of the products"',
    '',
    '',
    'class Shelf(models.Model):',
    '    code = models.CharField(max_length=5, db_comment="Code on the label")',
    '',
    '    class Meta:',
    '        db_table_comment = "Shelves of the shop"',
    '',
    '',
    'class Placement(models.Model):',
    '    product = models.ForeignKey("Product", on_delete=models.CASCADE, db_comment="Product on the shelf")',
    '    shelf = models.ForeignKey(Shelf, on_delete=models.CASCADE, db_comment="Shelf of the product")',
    '',
    '    class Meta:',
    '        db_table_comment = "Which product is on which shelf"',
    '',
    '',
    'class Product(models.Model):',
    '    name = models.CharField(max_length=50, db_comment="Name in the catalogue")',
    '    tags = models.ManyToManyField(Tag)',
    '    shelves = models.ManyToManyField(Shelf, through=Placement)',
    '',
    '    class Meta:',
    '        db_table_comment = "Products of the shop"',
    '',
  ].join('\n');
  const root = commentsProject(models, {});
  write(root, 'docs/codice/01-architettura.md', '# Architettura\n\nTesto.\n');
  // code-docs uses the Python of the project (django/.venv), as on the PC.
  const prefixes = spawnSync(djangoPython, ['-c', 'import sys; print(sys.prefix); print(sys.base_prefix)'], { encoding: 'utf8' }).stdout.split(/\r?\n/);
  if (prefixes[0] && prefixes[0] !== prefixes[1]) symlinkSync(prefixes[0], path.join(root, 'django', '.venv'), isWindows ? 'junction' : undefined);
  const html = path.join(mkdtempSync(path.join(tmpdir(), 'fmc-docs-m2m-')), 'docs.html');
  const res = runScript('code-docs.mjs', ['--html', html, '--json', '--settings', 'config.settings.test'], root, { FMC_TEST_PYTHON: djangoPython });
  assert.equal(res.status, 0, res.stdout + res.stderr);
  const report = JSON.parse(res.stdout);
  assert.deepEqual(report.warnings, []);
  assert.deepEqual(report.missingComments, []);
  const page = readFileSync(html, 'utf8');
  assert.match(page, /Molti-a-molti, tabella di collegamento <code>shop_product_tags<\/code> \(creata da Django\)/);
  assert.match(page, /Molti-a-molti, tabella di collegamento <code>shop_placement<\/code>: Which product is on which shelf/);
});

/** Commits the given files on top of the project and returns the new commit. */
function commitFiles(root, files, message) {
  for (const [name, text] of Object.entries(files)) {
    if (text === null) rmSync(path.join(root, name), { force: true });
    else write(root, name, text);
  }
  gitIn(root, 'add', '-A');
  gitIn(root, '-c', 'user.email=test@example.com', '-c', 'user.name=test', 'commit', '-q', '-m', message);
  return gitIn(root, 'rev-parse', 'HEAD').stdout.trim();
}

const commentsCheck = (root, a, b, extra = []) => {
  const res = runScript('comments-only-check.mjs', [a, b, '--json', ...extra], root);
  return { status: res.status, report: res.stdout ? JSON.parse(res.stdout) : null, stderr: res.stderr };
};

test('comments-only-check: Python compared on the AST without docstrings (G08, X53)', () => {
  const py = [
    '"""Orders of the shop: a long docstring',
    'on more lines."""',
    'import math',
    '',
    '',
    'def total(rows):',
    '    """Sum of the rows."""',
    '    # loop over the rows',
    '    result = 0',
    '    for row in rows:',
    '        result += row  # add',
    '    return math.floor(result)',
    '',
  ].join('\n');
  const root = makeProject({ 'django/apps/shop/orders.py': py, 'django/apps/shop/old.py': 'x = 1\n', 'docs/codice/01.md': '# A\n' });
  const first = gitIn(root, 'rev-parse', 'HEAD').stdout.trim();
  // Only comments and docstrings: same AST, documentation ignored.
  const comments = commitFiles(root, {
    'django/apps/shop/orders.py': 'import math\n\n\ndef total(rows):\n    # G08: one line\n    result = 0\n    for row in rows:\n        result += row\n    return math.floor(result)\n',
    'docs/codice/01.md': '# A\n\nMore text.\n',
  }, 'comments');
  const same = commentsCheck(root, first, comments);
  assert.equal(same.status, 0, JSON.stringify(same.report));
  assert.deepEqual(same.report.differences, []);
  assert.equal(same.report.python, 1);
  assert.deepEqual(same.report.ignored, ['docs/codice/01.md']);
  // An indentation lost: the return moves into the loop. The AST tells it, a diff without spaces does not.
  const indent = commitFiles(root, { 'django/apps/shop/orders.py': 'import math\n\n\ndef total(rows):\n    result = 0\n    for row in rows:\n        result += row\n        return math.floor(result)\n' }, 'indent');
  const moved = commentsCheck(root, comments, indent);
  assert.equal(moved.status, 1);
  assert.deepEqual(moved.report.differences, [{ file: 'django/apps/shop/orders.py', reason: 'the code changed, not only comments (AST without docstrings differs)' }]);
  // A file that no longer parses, an added and a removed file, a changed file that is not Python.
  const broken = commitFiles(root, {
    'django/apps/shop/orders.py': 'import math\n\n\ndef total(rows):\nresult = 0\n',
    'django/apps/shop/new.py': 'y = 2\n',
    'django/apps/shop/old.py': null,
    'deploy/schedule.yml': 'tasks: []\n',
  }, 'broken');
  const many = commentsCheck(root, indent, broken);
  assert.equal(many.status, 1);
  const reasons = Object.fromEntries(many.report.differences.map((d) => [d.file, d.reason]));
  assert.match(reasons['django/apps/shop/orders.py'], /^not parseable: SyntaxError: .* \(line 5\)$/);
  assert.equal(reasons['django/apps/shop/new.py'], 'added');
  assert.equal(reasons['django/apps/shop/old.py'], 'removed');
  assert.match(reasons['deploy/schedule.yml'], /neither Python nor frontend/);
  // Wrong commits: usage error.
  assert.equal(commentsCheck(root, 'nope', broken).status, 2);
  assert.equal(runScript('comments-only-check.mjs', [first], root).status, 2);
});

test('comments-only-check: frontend compared on the production build at both commits, ignoring hashes and source maps, in worktrees (G08, X53)', () => {
  // A fake Angular build: comments stripped, file names with a new hash at every build, a source map.
  const buildMjs = [
    "import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';",
    "import path from 'node:path';",
    "const out = process.argv.find((a) => a.startsWith('--output-path=')).split('=')[1];",
    "if (!process.argv.includes('--configuration') || !process.argv.includes('production')) process.exit(3);",
    "const code = readFileSync('src/app.ts', 'utf8').replace(/\\/\\*[\\s\\S]*?\\*\\//g, '').replace(/\\/\\/.*$/gm, '').split('\\n').map((l) => l.trim()).filter(Boolean).join(';');",
    "const hash = Math.random().toString(36).slice(2, 10).toUpperCase().padEnd(8, 'X');",
    "mkdirSync(path.join(out, 'browser'), { recursive: true });",
    "writeFileSync(path.join(out, 'browser', `main-${hash}.js`), `${code}\\n//# sourceMappingURL=main-${hash}.js.map\\n`);",
    "writeFileSync(path.join(out, 'browser', `main-${hash}.js.map`), String(Math.random()));",
    "writeFileSync(path.join(out, 'browser', 'index.html'), `<script src=\"main-${hash}.js\"></script>\\n`);",
    '',
  ].join('\n');
  const root = makeProject({
    'angular/package.json': JSON.stringify({ name: 'demo', private: true, scripts: { build: 'node build.mjs' } }),
    'angular/build.mjs': buildMjs,
    'angular/src/app.ts': 'export const a = 1;\nexport const b = 2;\n',
  });
  const first = gitIn(root, 'rev-parse', 'HEAD').stdout.trim();
  const comments = commitFiles(root, { 'angular/src/app.ts': '// G08: one line\nexport const a = 1; /* note */\nexport const b = 2;\n' }, 'comments');
  const same = commentsCheck(root, first, comments);
  assert.equal(same.status, 0, JSON.stringify(same) );
  assert.equal(same.report.frontend, true);
  assert.deepEqual(same.report.differences, []);
  // Two lines joined by the removal of a comment: the compiled code changes.
  const joined = commitFiles(root, { 'angular/src/app.ts': 'export const a = 1 + 2;\n' }, 'joined');
  const diff = commentsCheck(root, comments, joined);
  assert.equal(diff.status, 1);
  assert.deepEqual(diff.report.differences, [{ file: 'build: browser/main-HASH.js', reason: 'compiled file differs' }]);
  // The working folder of the project is never touched: no worktree left, nothing to commit.
  assert.equal(gitIn(root, 'worktree', 'list').stdout.trim().split('\n').length, 1);
  assert.equal(gitIn(root, 'status', '--porcelain').stdout, '');
  assert.equal(existsSync(path.join(root, 'angular', 'dist')), false);
  // A build that fails at one commit: exit 2.
  const failing = commitFiles(root, { 'angular/build.mjs': 'process.exit(1);\n' }, 'failing');
  const res = commentsCheck(root, joined, failing);
  assert.equal(res.status, 2);
  assert.match(res.report.error, /the production build failed at/);
});

test('comments-only-check: for a compiled CSS that differs, the rules added and removed (G08, X53)', () => {
  // A fake Tailwind: it reads the comments too, so a comment with "dropdown" adds the CSS of DaisyUI.
  const buildMjs = [
    "import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';",
    "import path from 'node:path';",
    "const out = process.argv.find((a) => a.startsWith('--output-path=')).split('=')[1];",
    "const source = readFileSync('src/app.html', 'utf8');",
    "const css = ['/* tailwind */', '.btn{color:red}', '@media (min-width:640px){.sm\\\\:flex{display:flex}}'];",
    "if (/dropdown/.test(source)) css.push('.dropdown{position:relative;display:inline-block}', '@media (hover:hover){.dropdown:hover .dropdown-content{visibility:visible}}');",
    "if (/progress/.test(source)) css.push('.progress{appearance:none;overflow:hidden}');",
    "const hash = Math.random().toString(36).slice(2, 10).toUpperCase().padEnd(8, 'X');",
    "mkdirSync(path.join(out, 'browser'), { recursive: true });",
    "writeFileSync(path.join(out, 'browser', `styles-${hash}.css`), css.join('\\n'));",
    '',
  ].join('\n');
  const root = makeProject({
    'angular/package.json': JSON.stringify({ name: 'demo', private: true, scripts: { build: 'node build.mjs' } }),
    'angular/build.mjs': buildMjs,
    'angular/src/app.html': '<!-- the progress bar of the upload -->\n<button class="btn">Ok</button>\n',
  });
  const first = gitIn(root, 'rev-parse', 'HEAD').stdout.trim();
  const comments = commitFiles(root, { 'angular/src/app.html': '<!-- opens the dropdown of the menu -->\n<button class="btn">Ok</button>\n' }, 'comments');
  const res = commentsCheck(root, first, comments);
  assert.equal(res.status, 1, JSON.stringify(res));
  assert.deepEqual(res.report.differences, [{
    file: 'build: browser/styles-HASH.css',
    reason: 'compiled file differs',
    cssAdded: ['.dropdown{position:relative;display:inline-block}', '@media (hover:hover) .dropdown:hover .dropdown-content{visibility:visible}'],
    cssRemoved: ['.progress{appearance:none;overflow:hidden}'],
  }]);
  const text = runScript('comments-only-check.mjs', [first, comments], root).stdout;
  assert.match(text, /build: browser\/styles-HASH\.css: compiled file differs\n {6}\+ \.dropdown\{position:relative;display:inline-block\}\n {6}\+ @media \(hover:hover\) \.dropdown:hover/);
  assert.match(text, /\n {6}- \.progress\{appearance:none;overflow:hidden\}\n/);
});
