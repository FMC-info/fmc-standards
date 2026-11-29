// SessionStart (rule H04):
// - once a day, updates the official Angular skills in the background;
// - tells Claude when the project's rules are older than the installed plugin.
// Whatever this script prints is added to Claude's context.

import path from 'node:path';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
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

if (messages.length) process.stdout.write(`${messages.join('\n')}\n`);
process.exit(0);
