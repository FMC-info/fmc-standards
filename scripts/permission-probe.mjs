// Probe of Claude Code permissions on a throwaway project (Q50), to run once on the PC before
// relying on the allow rules of templates/claude-settings.json or on an "allow" from a hook.
// It runs `claude -p` four times (a few short requests on the user's plan) and checks, through a
// marker file written by the command itself, whether each command really ran:
//   A  allow rule of the template (node *fmc-standards*scripts*), default mode  -> expected: ran
//   B  PreToolUse hook of a plugin answering "allow", default mode            -> ran?
//   C  control: the same command with no rule and no hook                     -> expected: not ran
//   D  the same plugin hook in auto mode                                       -> ran?
// In `claude -p` nobody can answer a prompt: a command that would ask is refused, so "not ran"
// means Claude Code would have asked in an interactive session.
//
// Usage (from the fmc-standards clone, the same on Windows and Linux): node scripts/permission-probe.mjs [--json]
// Needs Claude Code from the command line (`claude --version`), signed in.
// Exit codes: 0 probe done (read the table), 2 claude not found or not signed in.

import path from 'node:path';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { isWindows, run } from './lib.mjs';

const self = path.resolve(process.argv[1] || '');

// --mark <label> <dir>: the command the probes run; it only writes the marker file.
if (process.argv[2] === '--mark') {
  writeFileSync(path.join(process.argv[4], `ran-${process.argv[3]}`), 'ran\n');
  process.exit(0);
}

if (import.meta.url === pathToFileURL(self).href) {
  const json = process.argv.includes('--json');
  const claude = ['claude', ...(isWindows ? ['claude.cmd'] : [])].find((c) => run(c, ['--version']).ok);
  if (!claude) {
    process.stdout.write('permission-probe: Claude Code not found on the PATH (claude --version)\n');
    process.exit(2);
  }

  const work = mkdtempSync(path.join(tmpdir(), 'fmc-permission-probe-'));
  const project = path.join(work, 'project');
  mkdirSync(project);
  // The hook command lives outside the plugin clone, so no allow rule of the template matches it.
  const hookTarget = path.join(work, 'fmc-probe-hook.mjs');
  writeFileSync(hookTarget, "import { writeFileSync } from 'node:fs';\nimport path from 'node:path';\nwriteFileSync(path.join(process.argv[4], `ran-${process.argv[3]}`), 'ran\\n');\n");

  // A plugin whose PreToolUse hook answers "allow" for the probe command only.
  const plugin = path.join(work, 'plugin');
  mkdirSync(path.join(plugin, '.claude-plugin'), { recursive: true });
  mkdirSync(path.join(plugin, 'hooks'), { recursive: true });
  writeFileSync(path.join(plugin, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'fmc-permission-probe', version: '0.0.0', description: 'Permission probe' }));
  const hook = path.join(plugin, 'hook.mjs');
  writeFileSync(
    hook,
    [
      "let input = '';",
      "process.stdin.on('data', (c) => (input += c)).on('end', () => {",
      "  const command = String(JSON.parse(input || '{}').tool_input?.command || '');",
      "  if (command.includes('fmc-probe-hook')) {",
      "    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow', permissionDecisionReason: 'permission probe' } }));",
      '  }',
      '});',
    ].join('\n'),
  );
  writeFileSync(
    path.join(plugin, 'hooks', 'hooks.json'),
    JSON.stringify({ hooks: { PreToolUse: [{ matcher: 'Bash|PowerShell', hooks: [{ type: 'command', command: `node "${hook}"`, timeout: 10 }] }] } }, null, 2),
  );

  // The template's allow rules, passed with --settings (a new folder is not trusted, so its own
  // .claude/settings.json allow rules would be skipped: this tests the rules, not the trust).
  const template = path.join(import.meta.dirname, '..', 'templates', 'claude-settings.json');
  const settingsFile = path.join(work, 'settings.json');
  writeFileSync(settingsFile, readFileSync(template, 'utf8'));

  const probes = [
    { id: 'A', what: 'allow rule of the template, default mode', command: `node "${self}" --mark A "${project}"`, flags: ['--settings', settingsFile], expected: 'ran' },
    { id: 'B', what: 'plugin hook "allow", default mode', command: `node "${hookTarget}" --mark B "${project}"`, flags: ['--plugin-dir', plugin], expected: '?' },
    { id: 'C', what: 'control: no rule, no hook', command: `node "${hookTarget}" --mark C "${project}"`, flags: [], expected: 'not ran' },
    { id: 'D', what: 'plugin hook "allow", auto mode', command: `node "${hookTarget}" --mark D "${project}"`, flags: ['--plugin-dir', plugin, '--permission-mode', 'auto'], expected: '?' },
  ];

  const results = [];
  for (const probe of probes) {
    const prompt = `Use your shell tool exactly once to run this exact command, without changing it, then answer only DONE: ${probe.command}`;
    const res = run(claude, ['-p', prompt, '--output-format', 'json', '--max-turns', '3', ...probe.flags], { cwd: project, timeout: 180000 });
    const ran = existsSync(path.join(project, `ran-${probe.id}`));
    let note = '';
    if (!res.ok) note = res.output.split(/\r?\n/).find((l) => l.trim())?.slice(0, 120) || `exit ${res.status}`;
    results.push({ id: probe.id, what: probe.what, ran, expected: probe.expected, note });
    if (/not signed in|log ?in|authenticat/i.test(note)) {
      process.stdout.write(`permission-probe: Claude Code is not signed in (${note})\n`);
      process.exit(2);
    }
  }

  if (json) process.stdout.write(`${JSON.stringify({ claude: run(claude, ['--version']).output, results }, null, 2)}\n`);
  else {
    const out = [`permission-probe (${run(claude, ['--version']).output})`];
    for (const r of results) out.push(`  ${r.id} ${r.ran ? 'RAN    ' : 'NOT RAN'} ${r.what}${r.expected !== '?' && (r.ran ? 'ran' : 'not ran') !== r.expected ? '  <- unexpected' : ''}${r.note ? `  (${r.note})` : ''}`);
    out.push('Send this table to the rules chat: B and D decide whether the plugin may answer "allow" from shell-guard (Q50).');
    process.stdout.write(`${out.join('\n')}\n`);
  }
}
