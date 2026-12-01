// PreToolUse guard for Claude's own reading tools (Read, Grep), rule G06.
// shell-guard.mjs stops shell commands that touch the real .env, but Read and Grep are not
// shell commands: a Grep with a wide glob (**/*.env*) printed .env lines with their values.
// Here a Read of a real .env, a Grep inside one, or a Grep glob that matches one is blocked.
// The project's .claude/settings.json adds Read deny rules as a second layer (best effort for Grep).

import path from 'node:path';
import { feedback, readPayload, toPosix } from './lib.mjs';

const payload = readPayload();
const input = payload.tool_input || {};

/** A real .env file: .env or .env.<anything> except .env.example. */
const isRealEnv = (name) => /^\.env(\..+)?$/.test(name) && name !== '.env.example';

/** Rough glob -> RegExp, enough to tell whether a pattern can match a .env file. */
function globToRegExp(glob) {
  let out = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      out += glob[i + 2] === '/' ? '(?:.*/)?' : '.*';
      i += glob[i + 2] === '/' ? 2 : 1;
    } else if (c === '*') out += '[^/]*';
    else if (c === '?') out += '[^/]';
    else if (c === '{') out += '(?:';
    else if (c === '}') out += ')';
    else if (c === ',') out += '|';
    else out += c.replace(/[.+^$()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`(?:^|/)${out}$`);
}

const ENV_SAMPLES = ['.env', '.env.local', '.env.prod', 'django/.env', 'django/.env.local'];
const refuse = (what) =>
  feedback(`Blocked: ${what} would show the real .env, which holds secrets that only the user reads (G06). Use .env.example for variable names, or ask the user. For Grep, narrow the glob (e.g. *.py) so it cannot match .env files.`);

const target = toPosix(input.file_path || input.path || '');
if (target && isRealEnv(path.posix.basename(target))) refuse(`reading ${path.posix.basename(target)}`);

if (input.glob) {
  // A negated glob (!.env) excludes files: it never makes the search reach a .env.
  for (const glob of String(input.glob).split(/\s+/).filter((g) => g && !g.startsWith('!'))) {
    const re = globToRegExp(glob);
    if (ENV_SAMPLES.some((name) => re.test(name))) refuse(`the glob "${glob}"`);
  }
}

process.exit(0);
