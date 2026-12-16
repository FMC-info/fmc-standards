// Steps 0-3 of /fmc:aggiorna-standard in one report (Strumenti X41), without changing anything:
//   0. plugin installed on this PC compared with the latest published one (plugin-version.mjs);
//   1. rules version of the project and plugin, progress line in HANDOFF.md;
//   2. what sync-standards.mjs would copy (rules new, changed, removed; missing deny entries);
//   3. rule tests of templates/tests on the project's code (run-rule-tests.py, with the project's
//      virtualenv) and check-rules errors per rule with the plugin's new rules.
// The model reads the report and takes the decisions (skipRules, phase of the plan, fix now).
//
// Usage (from the project root): node update-report.mjs [--offline] [--skip-tests] [--json]
//   --offline     do not ask GitHub for the latest version (step 0 skipped)
//   --skip-tests  do not run the rule tests (they start Django: tens of seconds)
// Exit codes: 0 report written, 1 a newer plugin is published (update it first, nothing else
// is run), 2 not an FMC project.

import path from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { findPython, readJson, run } from './lib.mjs';

const args = process.argv.slice(2);
const json = args.includes('--json');
const root = process.cwd();
const scripts = import.meta.dirname;
const pluginRoot = path.resolve(scripts, '..');
const report = {};

function finish(code) {
  if (json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  else process.stdout.write(`${text().join('\n')}\n`);
  process.exitCode = code;
}

function text() {
  const out = [];
  if (report.error) return [`update-report: ${report.error}`];
  if (report.plugin) out.push(`0. Plugin: ${report.plugin.status}${report.plugin.detail ? ` - ${report.plugin.detail}` : ''}`);
  if (report.plugin?.status === 'NEWER PUBLISHED') {
    out.push('   Update the plugin first and restart Claude Code: nothing else was checked.');
    return out;
  }
  const v = report.versions;
  out.push(`1. Rules: project ${v.project || 'none'}, plugin ${v.plugin}${v.project === v.plugin ? ' (same version)' : ' (new version)'}`);
  out.push(`   HANDOFF.md: ${v.progress || 'no "Aggiornamento standard" line'}`);
  const s = report.sync;
  if (s.error) out.push(`2. Sync: ${s.error}`);
  else {
    out.push(`2. Sync: ${s.files.length} rule files to copy, ${s.obsolete.length} to remove, ${s.missingDeny.length} deny entries missing`);
    for (const f of s.files) out.push(`   ${f.status.padEnd(7)} ${f.name}`);
    for (const f of s.obsolete) out.push(`   remove  ${f}`);
  }
  const t = report.ruleTests;
  if (t.skipped) out.push(`3a. Rule tests: ${t.skipped}`);
  else {
    out.push(`3a. Rule tests: ${t.pass} pass, ${t.fail.length} fail, ${t.skip} skip${t.error ? ` - ${t.error}` : ''}`);
    for (const line of t.fail) out.push(`   ${line}`);
  }
  const c = report.checkRules;
  if (c.error) out.push(`3b. check-rules: ${c.error}`);
  else {
    out.push(`3b. check-rules (plugin ${v.plugin}): ${c.errors} errors, ${c.warnings} warnings in ${c.files} files`);
    for (const [rule, n] of Object.entries(c.errorsByRule)) out.push(`   ${rule}: ${n} errors`);
  }
  return out;
}

if (!existsSync(path.join(root, 'django')) && !existsSync(path.join(root, 'angular'))) {
  report.error = 'not an FMC project (no django/ or angular/ here)';
  finish(2);
} else {
  // 0. Plugin version.
  if (args.includes('--offline')) report.plugin = { status: 'NOT CHECKED', detail: '--offline' };
  else {
    const check = run(process.execPath, [path.join(scripts, 'plugin-version.mjs')], { cwd: root });
    const status = check.status === 0 ? 'UP TO DATE' : check.status === 1 ? 'NEWER PUBLISHED' : 'NOT CHECKED';
    report.plugin = { status, detail: check.output.split('\n')[0] };
  }
  if (report.plugin.status === 'NEWER PUBLISHED') {
    finish(1);
  } else {
    // 1. Versions and progress.
    const versionFile = path.join(root, '.claude', 'standards', 'VERSION');
    const handoff = existsSync(path.join(root, 'HANDOFF.md')) ? readFileSync(path.join(root, 'HANDOFF.md'), 'utf8') : '';
    report.versions = {
      project: existsSync(versionFile) ? readFileSync(versionFile, 'utf8').trim() : null,
      plugin: readJson(path.join(pluginRoot, '.claude-plugin', 'plugin.json'), {}).version,
      progress: (handoff.match(/Aggiornamento standard [^\r\n]*/) || [null])[0],
    };

    // 2. What the sync would do (report only, never --apply here).
    const sync = run(process.execPath, [path.join(scripts, 'sync-standards.mjs'), '--json'], { cwd: root });
    try {
      const parsed = JSON.parse(sync.stdout);
      report.sync = { files: parsed.files || [], obsolete: parsed.obsolete || [], missingDeny: parsed.missingDeny || [] };
    } catch {
      report.sync = { error: sync.output.split('\n')[0] || 'sync-standards.mjs gave no report' };
    }

    // 3a. Rule tests, with the project's Python.
    if (args.includes('--skip-tests')) report.ruleTests = { skipped: 'not run (--skip-tests)' };
    else if (!existsSync(path.join(root, 'django', 'manage.py'))) report.ruleTests = { skipped: 'no django/manage.py' };
    else {
      const tests = run(findPython(root), [path.join(scripts, 'run-rule-tests.py'), path.join(root, 'django')], { cwd: root });
      const lines = tests.stdout.split(/\r?\n/);
      report.ruleTests = {
        pass: lines.filter((l) => l.startsWith('PASS ')).length,
        fail: lines.filter((l) => l.startsWith('FAIL ')),
        skip: lines.filter((l) => l.startsWith('SKIP ')).length,
        error: tests.ok || lines.some((l) => /^(PASS|FAIL|SKIP) /.test(l)) ? '' : tests.output.split('\n').slice(-2).join(' '),
      };
    }

    // 3b. check-rules of the plugin (the new rules), on the whole project.
    const rules = run(process.execPath, [path.join(scripts, 'check-rules.mjs'), '--all', '--json'], { cwd: root });
    try {
      const parsed = JSON.parse(rules.stdout);
      const errorsByRule = {};
      for (const f of parsed.findings.filter((x) => x.level === 'error')) errorsByRule[f.rule] = (errorsByRule[f.rule] || 0) + 1;
      report.checkRules = { files: parsed.checked, errors: parsed.errors, warnings: parsed.warnings, errorsByRule: Object.fromEntries(Object.entries(errorsByRule).sort((a, b) => b[1] - a[1])) };
    } catch {
      report.checkRules = { error: rules.output.split('\n')[0] || 'check-rules gave no report' };
    }
    finish(0);
  }
}
