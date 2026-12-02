// Compares the installed fmc plugin with the latest version published on GitHub (main).
// /fmc:aggiorna-standard runs it first: the copy in ${CLAUDE_PLUGIN_ROOT} is the one installed
// on this PC, which can be older than main if the plugin has not been updated yet.
// Exit codes: 0 up to date, 1 a newer version exists, 2 the check failed (offline, GitHub down).

import { readFileSync } from 'node:fs';
import path from 'node:path';

const root = process.env.CLAUDE_PLUGIN_ROOT || path.resolve(import.meta.dirname, '..');
const url = process.env.FMC_VERSION_URL || 'https://raw.githubusercontent.com/FMC-info/fmc-standards/main/.claude-plugin/plugin.json';

const installed = JSON.parse(readFileSync(path.join(root, '.claude-plugin', 'plugin.json'), 'utf8')).version;

/** -1, 0, 1 like a comparator, on dotted numeric versions (0.7.10 > 0.7.9). */
function compare(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

let latest;
try {
  const response = await fetch(url, { signal: AbortSignal.timeout(10000), headers: { 'Cache-Control': 'no-cache' } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  latest = (await response.json()).version;
  if (!latest) throw new Error('no version field');
} catch (error) {
  console.log(`installed=${installed}`);
  console.log(`Could not read the latest version from GitHub (${error.message}). Ask the user whether to continue with ${installed}.`);
  process.exit(2);
}

console.log(`installed=${installed}`);
console.log(`latest=${latest}`);
if (compare(latest, installed) > 0) {
  console.log(`A newer fmc plugin is on GitHub: ${latest}. Update the plugin from a terminal (claude plugin marketplace update fmc-standards, then claude plugin update fmc@fmc-standards), then close and reopen Claude Code before running /fmc:aggiorna-standard again.`);
  process.exit(1);
}
console.log('The installed plugin is the latest version.');
