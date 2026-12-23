// Tests of the linter models (X54): templates/django/ruff.toml and templates/angular/eslint.config.js
// make the checks that check-rules.mjs no longer does, and check-rules verifies the project has them.
// Run on Linux and Windows by .github/workflows/test.yml; locally: node --test tests/linters.test.mjs
// ESLint needs `npm ci --prefix tests/lint` once (the CI does it); without it that test is skipped.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { checkRules, djangoPython, isWindows, makeProject, modelFile, scripts, write } from './helpers.mjs';

const lintDir = path.resolve(import.meta.dirname, 'lint');
const eslintBin = path.join(lintDir, 'node_modules', '.bin', isWindows ? 'eslint.cmd' : 'eslint');

/** ruff as a module of the test Python, else the one on the PATH; null when there is none. */
const ruffCommand = (() => {
  for (const [cmd, args] of [[djangoPython, ['-m', 'ruff']], ['ruff', []]]) {
    if (cmd && spawnSync(cmd, [...args, '--version'], { encoding: 'utf8', shell: isWindows && cmd === 'ruff' }).status === 0) return [cmd, args];
  }
  return null;
})();

/** fmc-check looks for ruff on the PATH: add the folder of the test Python, where pip puts it. */
const ruffEnv = { ...process.env, PATH: [djangoPython && path.isAbsolute(djangoPython) ? path.dirname(djangoPython) : '', process.env.PATH].filter(Boolean).join(path.delimiter) };

test('the model ruff.toml finds the machine clock, print() and names against PEP 8 (D07, G08, X54)', { skip: !ruffCommand && 'no ruff' }, () => {
  const root = makeProject({
    'django/manage.py': '',
    'django/apps/crm/services.py': [
      'from datetime import date, datetime',
      '',
      '',
      'def BadName():',
      '    print("left behind")',
      '    return date.today(), datetime.now()',
      '',
    ].join('\n'),
    'django/apps/crm/tests/test_services.py': 'def test_counts():\n    print("3 checked")\n',
    'django/apps/crm/management/commands/cleanup_logs.py': 'def handle():\n    print("deleted 42 rows")\n',
  });
  const [cmd, args] = ruffCommand;
  const res = spawnSync(cmd, [...args, 'check', '--no-cache', '--output-format', 'json', '.'], { cwd: path.join(root, 'django'), encoding: 'utf8' });
  const found = JSON.parse(res.stdout).map((f) => `${f.code}:${path.basename(f.filename)}:${f.location.row}`).sort();
  // print() is allowed in the tests and in the management commands, which write their summary (P20).
  assert.deepEqual(found, ['DTZ005:services.py:6', 'DTZ011:services.py:6', 'N802:services.py:4', 'T201:services.py:5']);
});

test('the model eslint.config.js finds ../ imports, any, native dialogs, Eager and buttons without type (A05, A09, A11, A24, U29, X54)', { skip: !existsSync(eslintBin) && 'run npm ci --prefix tests/lint first' }, (t) => {
  // Inside tests/lint, so that the configuration finds ESLint and its plugins in node_modules.
  const work = mkdtempSync(path.join(lintDir, 'work-'));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const put = (name, content) => {
    mkdirSync(path.dirname(path.join(work, name)), { recursive: true });
    writeFileSync(path.join(work, name), content);
  };
  put('eslint.config.js', modelFile('angular', 'eslint.config.js'));
  put('src/app/features/crm/crm.ts', [
    "import { ChangeDetectionStrategy, Component } from '@angular/core';",
    "import { helper } from '../shared/helper';",
    '',
    "@Component({ selector: 'app-crm', templateUrl: './crm.html', changeDetection: ChangeDetectionStrategy.Eager })",
    'export class Crm {',
    '  protected value: any = helper();',
    '',
    '  protected ask(): void {',
    "    if (confirm('Sure?')) console.log('yes');",
    "    console.error('kept');",
    '  }',
    '}',
    '',
  ].join('\n'));
  put('src/app/features/crm/ok.ts', [
    "import { Component } from '@angular/core';",
    "import { helper } from '@shared/helper';",
    "import { local } from './local';",
    '',
    "@Component({ selector: 'app-ok', template: '<button type=\"button\">Ok</button>' })",
    'export class Ok {',
    '  protected value: string = helper() + local();',
    '}',
    '',
  ].join('\n'));
  // Q31: eleven branches in one function, a warning until the project closes its phase.
  put('src/app/features/crm/busy.ts', `export function busy(n: number): number {\n${Array.from({ length: 10 }, (_, i) => `  if (n === ${i}) return ${i + 1};`).join('\n')}\n  return 0;\n}\n`);
  put('src/app/features/crm/crm.html', '<button (click)="go()">Vai</button>\n<button type="button" (click)="go()">Vai</button>\n');
  const res = spawnSync(eslintBin, ['src', '-f', 'json'], { cwd: work, encoding: 'utf8', shell: isWindows });
  const found = JSON.parse(res.stdout).flatMap((f) => f.messages.map((m) => `${path.basename(f.filePath)}:${m.line}:${m.severity === 2 ? 'error' : 'warning'}:${m.ruleId}`)).sort();
  assert.deepEqual(found, [
    'busy.ts:1:warning:complexity',
    'crm.html:1:error:@angular-eslint/template/button-has-type',
    'crm.ts:2:error:no-restricted-imports',
    'crm.ts:4:error:@angular-eslint/prefer-on-push-component-change-detection',
    'crm.ts:6:error:@typescript-eslint/no-explicit-any',
    'crm.ts:9:error:no-alert',
    'crm.ts:9:warning:no-console',
  ]);
});

test('check-rules: the linter configurations of the project have the checks moved to ruff and ESLint (X54)', () => {
  const linter = (report) => report.findings.filter((f) => ['D35', 'Q13'].includes(f.rule)).map((f) => `${f.level}:${f.file}:${f.message.match(/select ([A-Z0-9, ]+):|rule (\S+) is (missing|off)|is missing/)?.slice(1, 4).filter(Boolean).join(' ') || 'missing file'}`).sort();
  // The models of the plugin: nothing to say.
  const root = makeProject({ 'django/manage.py': '', 'angular/angular.json': '{}\n' });
  assert.deepEqual(linter(checkRules(root, ['--all']).report), []);
  // An older ruff.toml and an ESLint configuration without the rules, one of them switched off.
  write(root, 'django/ruff.toml', '[lint]\n# "DTZ" only in a comment\nselect = ["E4", "F", "N"]\n');
  write(root, 'angular/eslint.config.js', [
    'module.exports = [{ rules: {',
    "  'no-alert': 'error',",
    "  // 'no-restricted-imports': 'error',",
    "  '@angular-eslint/prefer-on-push-component-change-detection': 'off',",
    "  '@angular-eslint/template/button-has-type': ['error'],",
    '} }];',
    '',
  ].join('\n'));
  const { status, report } = checkRules(root, ['--all']);
  assert.equal(status, 1);
  assert.deepEqual(linter(report), [
    'error:angular/eslint.config.js:no-restricted-imports missing',
    'error:django/ruff.toml:DTZ, T20',
    'warning:angular/eslint.config.js:@angular-eslint/prefer-on-push-component-change-detection off',
  ]);
  // Without --all the configuration is checked only when it is among the changed files.
  assert.deepEqual(linter(checkRules(root, ['docs/a.md']).report), []);
  assert.ok(linter(checkRules(root, ['django/ruff.toml']).report).includes('error:django/ruff.toml:DTZ, T20'));
  // The OnPush rule comes with angular.configs.tsRecommended: not written, it is not missing.
  write(root, 'angular/eslint.config.js', "module.exports = [{ extends: [angular.configs.tsRecommended], rules: { 'no-alert': 'error', 'no-restricted-imports': ['error'], '@angular-eslint/template/button-has-type': 'error' } }];\n");
  assert.deepEqual(linter(checkRules(root, ['angular/eslint.config.js']).report).filter((f) => f.includes('eslint')), []);
  // No configuration at all.
  rmSync(path.join(root, 'django', 'ruff.toml'));
  rmSync(path.join(root, 'angular', 'eslint.config.js'));
  assert.deepEqual(linter(checkRules(root, ['--all']).report), ['error:angular/eslint.config.js:missing file', 'error:django/ruff.toml:missing file']);
});

test('fmc-check counts the readability findings of ruff without failing (Q31)', { skip: !ruffCommand && 'no ruff' }, () => {
  const branches = Array.from({ length: 11 }, (_, i) => `    if value == ${i}:\n        return ${i + 1}`).join('\n');
  const root = makeProject({
    'django/manage.py': '',
    'django/apps/crm/services.py': `def busy(value):\n${branches}\n    return 0\n`,
  });
  const res = spawnSync(process.execPath, [path.join(scripts, 'fmc-check.mjs'), '--only', 'backend', '--no-audit', '--json'], { cwd: root, encoding: 'utf8', env: ruffEnv });
  const report = JSON.parse(res.stdout);
  const advisory = report.results.find((r) => r.name === 'ruff (advisory)');
  // Too complex, no type hints on the argument and on the return value: counted, never a failure.
  assert.equal(advisory.status, 'PASS', JSON.stringify(advisory));
  assert.match(advisory.summary, /^3 to look at, not blocking \(C901 1, ANN001 1, ANN201 1; Q31\)$/);
  assert.equal(report.results.find((r) => r.name === 'ruff check').status, 'PASS');
});

test('check-rules warns about a Python file of more than 400 lines of code (Q31)', () => {
  const root = makeProject({ 'docs/a.md': 'x\n' });
  const body = (n) => `${Array.from({ length: n }, (_, i) => `A${i} = ${i}`).join('\n')}\n# a comment\n\n`;
  write(root, 'django/apps/crm/big.py', body(401));
  write(root, 'django/apps/crm/fine.py', body(400));
  write(root, 'django/apps/crm/tests/test_big.py', body(900));
  write(root, 'django/apps/crm/migrations/0001_initial.py', body(900));
  const { status, report } = checkRules(root, ['--all']);
  assert.equal(status, 0, 'Q31 is only a warning');
  assert.deepEqual(report.findings.filter((f) => f.rule === 'Q31').map((f) => `${f.level}:${f.file}`), ['warning:django/apps/crm/big.py']);
});
