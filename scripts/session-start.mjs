// SessionStart (rule H04):
// - once a day, updates the official Angular skills in the background;
// - tells Claude when the project's rules are older than the installed plugin;
// - tells Claude when HANDOFF.md, PROGETTO.md or docs/standardizzazione.md grew too long (Q07);
// - tells Claude what is missing in the environment: virtualenv, ruff, node, node_modules (X42).
// Whatever this script prints is added to Claude's context.

import path from 'node:path';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { environment, missingSummary } from './env-check.mjs';
import { dataDir, isWindows, projectDir, readJson, readPayload } from './lib.mjs';

const payload = readPayload();
const root = projectDir(payload);
const messages = [];

// 1. Daily skills update, detached so the session does not wait for it.
const stamp = path.join(dataDir(), 'skills-update.json');
const today = new Date().toISOString().slice(0, 10);
if (readJson(stamp, {}).day !== today) {
  writeFileSync(stamp, JSON.stringify({ day: today }));
  const child = spawn(isWindows ? 'npx.cmd' : 'npx', ['-y', 'skills', 'update', '-g', '-y'], {
    detached: true,
    stdio: 'ignore',
    shell: isWindows,
    windowsHide: true,
  });
  child.on('error', () => {});
  child.unref();
}

// 2. Rules version of this project compared with the installed plugin.
const isFmcProject = existsSync(path.join(root, 'django')) || existsSync(path.join(root, 'angular'));
if (isFmcProject) {
  const pluginRoot = process.env.CLAUDE_PLUGIN_ROOT || path.resolve(import.meta.dirname, '..');
  const pluginVersion = readJson(path.join(pluginRoot, '.claude-plugin', 'plugin.json'), {}).version;
  const versionFile = path.join(root, '.claude', 'standards', 'VERSION');

  if (!existsSync(versionFile)) {
    messages.push('fmc: this project is not under fmc-standards yet. Suggest /fmc:standardizza to the user before large changes.');
  } else {
    const projectVersion = readFileSync(versionFile, 'utf8').trim();
    if (pluginVersion && projectVersion !== pluginVersion) {
      messages.push(`fmc: project rules are version ${projectVersion}, the installed fmc-standards is ${pluginVersion}. Suggest /fmc:aggiorna-standard to the user.`);
    }
  }
}

// 3. Documents Claude rereads often (Q07): when they grow, propose the cleanup that moves history
// to docs/HISTORY.md. Sizes in bytes; docs/HISTORY.md itself is never loaded, so it has no limit.
const LIMITS = { 'HANDOFF.md': 4000, 'PROGETTO.md': 20000, [path.join('docs', 'standardizzazione.md')]: 20000 };
if (existsSync(path.join(root, '.claude', 'standards'))) {
  const big = Object.entries(LIMITS)
    .filter(([file, limit]) => existsSync(path.join(root, file)) && statSync(path.join(root, file)).size > limit)
    .map(([file, limit]) => `${file.split(path.sep).join('/')} ${Math.round(statSync(path.join(root, file)).size / 1000)} KB (limit ${limit / 1000} KB)`);
  if (big.length) {
    messages.push(`fmc: documents read in every task are too long: ${big.join(', ')}. Suggest the cleanup of rule Q07 to the user (history to docs/HISTORY.md, diff before the commit).`);
    // Many domain invariants make PROGETTO.md long: they can move to docs/invarianti.md (Q29).
    const projectFile = path.join(root, 'PROGETTO.md');
    const invariantRows = existsSync(projectFile)
      ? (readFileSync(projectFile, 'utf8').split(/^## /m).find((part) => part.startsWith('Invarianti di dominio')) || '')
          .split('\n')
          .filter((line) => /^\|\s*[A-Z]{1,4}-?\d+/.test(line)).length
      : 0;
    if (statSync(projectFile, { throwIfNoEntry: false })?.size > LIMITS['PROGETTO.md'] && invariantRows && !existsSync(path.join(root, 'docs', 'invarianti.md'))) {
      messages.push(`fmc: PROGETTO.md holds ${invariantRows} domain invariants: suggest moving the table to docs/invarianti.md (rule Q29, template in the plugin), leaving only the reference in PROGETTO.md.`);
    }
  }
}

// 4. Environment (X42): only what every task needs and is missing, so the first task does not
//    find it halfway. docker and gh are checked by /fmc:task when the work needs them.
if (existsSync(path.join(root, '.claude', 'standards'))) {
  const missing = missingSummary(environment(root), { neededOnly: true });
  if (missing) messages.push(`fmc: missing in this environment: ${missing}. Tell the user before starting work that needs it.`);
}

if (messages.length) process.stdout.write(`${messages.join('\n')}\n`);
process.exit(0);
