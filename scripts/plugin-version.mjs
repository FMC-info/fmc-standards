// Compares the installed fmc plugin with the latest version published on GitHub (main).
// /fmc:aggiorna-standard runs it first: the copy in ${CLAUDE_PLUGIN_ROOT} is the one installed
// on this PC, which can be older than main if the plugin has not been updated yet.
// The repository is treated as private even while it is public (it will become private): the
// version is read through the GitHub API with the login of this PC, never from a public address.
// Token: FMC_STANDARDS_TOKEN, or else the login of gh ("gh auth token"), or else the credential git
// already has for github.com (Git Credential Manager on Windows).
// Exit codes: 0 up to date, 1 a newer version exists, 2 the check failed (offline, GitHub down,
// no login, or a login that cannot read the repository).

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const root = process.env.CLAUDE_PLUGIN_ROOT || path.resolve(import.meta.dirname, '..');
const url = process.env.FMC_VERSION_URL || 'https://api.github.com/repos/FMC-info/fmc-standards/contents/.claude-plugin/plugin.json?ref=main';

/** Output of a command, or '' when it is missing or fails. Never prompts. */
function quiet(command, commandArgs, input) {
  const result = spawnSync(command, commandArgs, {
    input,
    encoding: 'utf8',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
    stdio: ['pipe', 'pipe', 'ignore'],
    timeout: 20000,
  });
  return result.status === 0 ? String(result.stdout || '') : '';
}

function findToken() {
  const own = (process.env.FMC_STANDARDS_TOKEN || '').trim();
  if (own) return own;
  const gh = quiet('gh', ['auth', 'token']).trim();
  if (gh) return gh;
  return /^password=(.+)$/m.exec(quiet('git', ['credential', 'fill'], 'protocol=https\nhost=github.com\n\n'))?.[1]?.trim() || '';
}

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
  const token = findToken();
  if (!token) throw new Error('no GitHub login on this PC: run "gh auth login"');
  const response = await fetch(url, {
    signal: AbortSignal.timeout(10000),
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github.raw+json', 'User-Agent': 'fmc-plugin-version', 'Cache-Control': 'no-cache' },
  });
  if (response.status === 401) throw new Error('GitHub refused the login (401): run "gh auth login" again');
  if (response.status === 403 || response.status === 404) throw new Error(`HTTP ${response.status}: this login cannot read FMC-info/fmc-standards`);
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
