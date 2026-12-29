// PreToolUse guard for Bash and PowerShell (rules H03, Q03, G06, D29).
// guard.mjs covers the file-editing tools; this one covers what a shell command could do instead:
// - read-only agents (explorer, architect, reviewer, auditor, updater) may only run reading commands;
// - nobody reads or writes the real .env, rewrites .claude/standards/ or edits committed migrations;
// - commits add files one by one, never `git add -A`; no force push; anything that touches main,
//   throws work away or reaches production (tags, ssh, update-site.sh, docker push) is shown to the
//   user for approval first.
// The checks are heuristics on the command text: they stop accidents, not a determined attacker.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { feedback, fmcPackageOf, isWindows, mayChangePackages, projectDir, readPayload, run, toPosix } from './lib.mjs';
import { findSecret } from './secrets.mjs';

const payload = readPayload();
const command = String(payload.tool_input?.command || '');
if (!command.trim()) process.exit(0);

const root = projectDir(payload);
const agent = String(payload.agent_type || '');
/**
 * One spelling for a path: forward slashes, Git Bash / MSYS drives (/c/Users) as C:/Users, and on
 * Windows case-insensitive. Used to recognise a copy from the plugin however the path is written.
 */
function samePath(p) {
  const posix = toPosix(String(p).replace(/^["']|["']$/g, '')).replace(/^\/([a-zA-Z])\//, (_, d) => `${d.toUpperCase()}:/`);
  const drive = posix.replace(/^([a-z]):\//, (_, d) => `${d.toUpperCase()}:/`);
  return /^[A-Z]:\//.test(drive) ? drive.toLowerCase() : drive;
}
const pluginRoot = toPosix(process.env.CLAUDE_PLUGIN_ROOT || path.resolve(import.meta.dirname, '..'));
const pluginPrefix = `${samePath(pluginRoot)}/`;
const text = toPosix(command);

/** Ask the user before running the command (permission prompt with the reason). */
function ask(reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: reason },
    }),
  );
  process.exit(0);
}

/** Split a command line into simple commands (pipes, &&, ||, ;, new lines). */
function segments(line) {
  return line
    .split(/\|\||&&|[|;\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Like segments(), but a separator inside quotes is part of an argument: grep -E '^###|^## ' file
 * is one command, not "grep -E '^###" and "^## ' file" (B-10).
 */
function segmentsOutsideQuotes(line) {
  const out = [];
  let current = '';
  let quote = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === quote) quote = '';
      else if (c === '\\' && quote === '"') {
        current += c + (line[i + 1] || '');
        i++;
        continue;
      }
      current += c;
    } else if (c === "'" || c === '"') {
      quote = c;
      current += c;
    } else if ((c === '|' || c === '&') && line[i + 1] === c) {
      out.push(current);
      current = '';
      i++;
    } else if (c === '|' || c === ';' || c === '\n') {
      out.push(current);
      current = '';
    } else {
      current += c;
    }
  }
  out.push(current);
  return out.map((s) => s.trim()).filter(Boolean);
}

/**
 * Split out command substitutions: returns the command with every $(...) and `...` replaced by a
 * placeholder, plus the inner commands (nested ones included), so each can be checked on its own.
 */
function substitutions(line) {
  const inner = [];
  let outer = '';
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '$' && line[i + 1] === '(') {
      let depth = 1;
      let j = i + 2;
      while (j < line.length && depth) {
        if (line[j] === '(') depth++;
        else if (line[j] === ')') depth--;
        j++;
      }
      const body = line.slice(i + 2, j - 1);
      const nested = substitutions(body);
      inner.push(nested.outer, ...nested.inner);
      outer += 'SUBST';
      i = j - 1;
    } else if (line[i] === '`') {
      const j = line.indexOf('`', i + 1);
      if (j === -1) break;
      inner.push(line.slice(i + 1, j));
      outer += 'SUBST';
      i = j;
    } else {
      outer += line[i];
    }
  }
  return { outer, inner };
}

/** The git subcommand and the words after it, skipping global options (git -C dir diff -> diff). */
function gitCall(words) {
  const withValue = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace']);
  for (let i = 1; i < words.length; i++) {
    const w = words[i];
    if (withValue.has(w)) i++;
    else if (!w.startsWith('-')) return { sub: w.replace(/^["']|["']$/g, '').toLowerCase(), args: words.slice(i + 1) };
  }
  return { sub: '', args: [] };
}

/**
 * Why a reading git subcommand would change something, or '' when it only reads.
 * Flags are judged per subcommand: -M is "detect renames" for diff and log, "rename" only for branch.
 */
function gitChanges(sub, args) {
  const flags = args.filter((a) => a.startsWith('-'));
  const values = args.filter((a) => !a.startsWith('-') && a !== '|');
  if (flags.some((f) => /^--output(=|$)/.test(f))) return '--output writes a file';
  if (sub === 'branch' || sub === 'tag') {
    // Listing only: no flag that deletes, renames, copies, forces or sets upstream (-a and -r list),
    // and a name only after a listing flag (git branch x creates a branch, git tag x a tag).
    // For tag, -a (annotate), -s (sign), -u (key), -e (edit), -m and -F (message) create a tag; for
    // branch, -a and -r list. -v verifies a tag and only reads.
    const changing = sub === 'tag' ? /^(-[dfmFaseu]+|--(delete|force|annotate|sign|local-user|message|file|edit|create-reflog))(=|$)/ : /^(-[dDmMcCfu]+|--(delete|move|copy|force|set-upstream-to|unset-upstream|edit-description|create-reflog|track|no-track|annotate|sign|message|file))(=|$)/;
    if (flags.some((f) => changing.test(f))) {
      return `git ${sub} with ${flags.join(' ')} changes refs`;
    }
    const listing = flags.some((f) => /^(-l|--list|--contains|--no-contains|--merged|--no-merged|--points-at|--sort|--format|-n\d*|--column|--no-column|-i|--ignore-case|--omit-empty|--color|-v|--verify|-a|--all|-r|--remotes|-vv?|--verbose|--show-current)(=|$)/.test(f));
    if (values.length && !listing) return `git ${sub} ${values[0]} creates a ${sub}`;
    return '';
  }
  if (sub === 'remote') {
    return values.length === 0 || ['show', 'get-url'].includes(values[0]) ? '' : `git remote ${values[0]} changes remotes`;
  }
  if (sub === 'config') {
    // git config key reads one value; a second value, a writing flag or a set/unset verb writes.
    const writes = flags.some((f) => /^(--unset|--unset-all|--add|--replace-all|--rename-section|--remove-section|-e|--edit)$/.test(f));
    const verb = (values[0] || '').toLowerCase();
    if (writes || ['set', 'unset', 'rename-section', 'remove-section', 'edit'].includes(verb)) return 'git config would change settings';
    if (!['get', 'list'].includes(verb) && values.length > 1) return 'git config key value writes settings';
    return '';
  }
  return '';
}

/**
 * The command without the text between quotes: a > inside a quoted argument is text, not a
 * redirection (git commit -m "… <a@b.c>" -- file, grep -E "x([:{ >)])" file; B-30 and B-34 of
 * bartolomeo). A command that hands a quoted string to another shell keeps it, because there the
 * quoted > does write (bash -c "echo x > file").
 */
const INNER_SHELL = /(^|[\s;&|(])(bash|sh|zsh|dash|cmd|cmd\.exe|powershell|pwsh|eval|ssh|xargs|wsl|su|sudo|env|watch|timeout|nohup|Invoke-Expression|iex)(\.exe)?(\s|$)/i;
const withoutQuoted = (s) => (INNER_SHELL.test(s) ? s : s.replace(/'[^']*'|"(?:[^"\\]|\\.)*"/g, '""'));

/** Output redirection to a file (2>&1 and >/dev/null are fine; a > inside quotes is text). */
const writesFile = (s) => /(^|[^0-9&])>{1,2}\s*(?!&|\/dev\/null|\$null|nul\b)[^\s]/i.test(withoutQuoted(s).replace(/\d?>&\d/g, ''));

const WRITE_COMMANDS = /\b(tee|sed\s+-i|perl\s+-i|mv|cp|rm|rmdir|unlink|truncate|dd|install|chmod|chown|touch|Set-Content|Add-Content|Out-File|New-Item|Remove-Item|Move-Item|Copy-Item|Rename-Item|Clear-Content)\b/i;
const changesFiles = (s) => writesFile(s) || WRITE_COMMANDS.test(s);

// --- 1. Read-only agents -----------------------------------------------------------------
const READ_ONLY_AGENTS = /(^|:)(explorer|architect|reviewer|domain-reviewer|auditor|updater)$/;
const READ_COMMANDS = new Set([
  'ls', 'dir', 'cat', 'type', 'head', 'tail', 'wc', 'grep', 'egrep', 'rg', 'find', 'sort', 'uniq', 'cut', 'tr',
  'echo', 'pwd', 'stat', 'file', 'tree', 'diff', 'which', 'where', 'basename', 'dirname', 'realpath', 'test', '[',
  'get-childitem', 'gci', 'get-content', 'gc', 'select-string', 'get-item', 'measure-object', 'select-object',
  'format-table', 'format-list', 'where-object', 'sort-object', 'test-path', 'resolve-path', 'get-location',
]);
const READ_GIT = new Set(['diff', 'log', 'show', 'status', 'ls-files', 'grep', 'blame', 'rev-parse', 'describe', 'shortlog', 'cat-file', 'ls-tree', 'branch', 'tag', 'remote', 'config', 'merge-base', 'rev-list', 'name-rev', 'for-each-ref', 'diff-tree', 'whatchanged']);

if (READ_ONLY_AGENTS.test(agent)) {
  const refuse = (why) =>
    feedback(`Blocked: ${agent} is read-only and may run only reading commands (${why}). Report what you need instead of running it.`);
  // Command substitutions are fine when what they run is itself a reading command
  // (git diff $(git merge-base main HEAD)): every inner command goes through the same checks.
  const { outer, inner } = substitutions(command);
  for (const segment of [outer, ...inner].flatMap(segmentsOutsideQuotes)) {
    const words = segment.replace(/^\s*(?:[A-Za-z_]\w*=\S*\s+)*/, '').split(/\s+/);
    const name = (words[0] || '').toLowerCase().replace(/^.*[\\/]/, '').replace(/^["']|["']$/g, '');
    if (writesFile(segment)) refuse('no output redirection to files');
    if (name === 'git') {
      const { sub, args } = gitCall(words);
      if (!READ_GIT.has(sub)) refuse(`git ${sub || ''} is not a reading command`.trim());
      const change = gitChanges(sub, args);
      if (change) refuse(change);
      continue;
    }
    if (name === 'find' && /\s-(exec|execdir|delete|ok|fprint|fls)\b/.test(segment)) refuse('find without -exec or -delete');
    if (!READ_COMMANDS.has(name)) refuse(`"${words[0]}" is not in the list of reading commands`);
  }
  // No exit here: a reading command still goes through the checks below, the real .env first
  // (cat django/.env is a reading command too, and it used to pass for the read-only agents).
}

/**
 * Q24: main receives only work that /fmc:verifica has checked, exactly as it is.
 * /fmc:verifica writes "Ultima verifica: <ref> <commit> <date> <result>" in HANDOFF.md; the content
 * going to main must be identical to that commit (HANDOFF.md aside, since the line itself lives there)
 * and the result must be PULITO or SOLO AVVISI. Only in projects under the rules (.claude/standards/).
 */
function requireVerified(target, source = target) {
  if (!existsSync(path.join(root, '.claude', 'standards'))) return;
  if (otherRepo) return; // main of another repository (a package next to the project): not this project's main
  requireStandardizationDone(source);
  const how = 'Run /fmc:verifica main on this exact content first; main receives only verified work (Q24).';
  let handoff = '';
  try {
    handoff = readFileSync(path.join(root, 'HANDOFF.md'), 'utf8');
  } catch {
    // No HANDOFF.md: no verification on record.
  }
  const lines = [...handoff.matchAll(/Ultima verifica:\s*\S+\s+([0-9a-f]{7,40})\s+\S+\s+(PULITO|SOLO AVVISI|DA CORREGGERE)/gi)];
  if (!lines.length) feedback(`Blocked: HANDOFF.md has no "Ultima verifica:" line. ${how}`);
  const [, commit, result] = lines.at(-1);
  if (/DA CORREGGERE/i.test(result)) feedback(`Blocked: the last verification (${commit.slice(0, 7)}) says DA CORREGGERE. Fix the problems and verify again (Q24).`);
  const same = run('git', ['diff', '--quiet', commit, target, '--', '.', ':(exclude)HANDOFF.md'], { cwd: root });
  if (same.status !== 0) feedback(`Blocked: ${target} is not the content verified in ${commit.slice(0, 7)} (it changed after the verification, or that commit is unknown). ${how}`);
}

/**
 * Q26: while docs/standardizzazione.md says "Stato: in corso", main receives nothing: the work goes on
 * in a chain of branches and only the last one is released. A hotfix/ branch is the one exception.
 */
function requireStandardizationDone(source) {
  let plan = '';
  try {
    plan = readFileSync(path.join(root, 'docs', 'standardizzazione.md'), 'utf8');
  } catch {
    return; // no plan: nothing being standardized
  }
  if (!/^\s*\**\s*Stato\s*:?\**\s*:?\s*in corso/im.test(plan)) return;
  const branch = source === 'HEAD' ? run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root }).output.trim() : source;
  if (/^(origin\/)?hotfix\//.test(branch)) return;
  feedback(`Blocked: the standardization is still in progress (docs/standardizzazione.md, "Stato: in corso"), so nothing goes to main. Close this branch and start the next one from it; the release comes from the last branch (Q26). Urgent security fixes go on a hotfix/ branch from main.`);
}

/**
 * The command without the text of git commit and tag messages (-m "...", or a heredoc read by -F -).
 * A message may name the .env file ("keep .env out of the image") without touching it.
 * Only messages of git commit and git tag are dropped: a heredoc fed to python or node stays,
 * because that is a script that could open the file.
 */
function withoutCommitMessages(cmd) {
  const gitMessage = /(\bgit\b[^\n|;&]*\b(?:commit|tag)\b[^\n|;&]*?)(?:-m|--message)(?:=|\s+)("(?:[^"\\]|\\.)*"|'[^']*')/;
  let out = cmd;
  for (let previous = ''; previous !== out; ) {
    previous = out;
    out = out.replace(gitMessage, '$1');
  }
  return out.replace(
    /(\bgit\b[^\n|;&]*\b(?:commit|tag)\b[^\n|;&]*<<-?\s*['"]?(\w+)['"]?[^\n]*\n)[\s\S]*?(\n\s*\2\s*(?:\n|$))/g,
    '$1$3',
  );
}

// --- 2. Protected files -------------------------------------------------------------------
// The real .env holds secrets: no command reads or writes it (.env.example is fine).
const REAL_ENV = /(^|[\s'"=/\\(])\.env(\.(?!example\b)[\w.-]+)?(?=$|[\s'";|&)<>])/;
// Whether a .env exists says nothing of its content (B-8: does this worktree have its own .env?):
// test -e/-f/-s, [ -f ... ], [[ -f ... ]], PowerShell Test-Path and ls (names, sizes and dates only).
const EXISTENCE_CHECK = /^(?:(?:if|elif|while|!)\s+)*(?:test\s+-[efs]\s+\S+|\[\[?\s+(?:!\s+)?-[efs]\s+\S+\s+\]\]?|test-path\s+(?:-path\s+|-literalpath\s+)?\S+|ls(?:\s+-[a-zA-Z]+)*(?:\s+[^\s<>]+)+)$/i;
function onlyChecksEnvExists(cmd) {
  const { outer, inner } = substitutions(cmd);
  const touching = [outer, ...inner].flatMap(segmentsOutsideQuotes).filter((s) => REAL_ENV.test(s));
  // No pipe at all: ls django/.env | xargs cat would read it.
  const unquoted = cmd.replace(/'[^']*'|"(?:[^"\\]|\\.)*"/g, '""');
  if (/(^|[^|])\|(?!\|)/.test(unquoted)) return false;
  return touching.length > 0 && !inner.some((s) => REAL_ENV.test(s)) && touching.every((s) => EXISTENCE_CHECK.test(s) && !writesFile(s));
}
if (REAL_ENV.test(withoutCommitMessages(text)) && !onlyChecksEnvExists(text)) {
  feedback('Blocked: the command touches a real .env file, which holds secrets and only the user reads or edits. Use .env.example, or ask the user for the value you need (G06). Only whether it exists can be checked: test -e <dir>/.env (Linux), Test-Path <dir>\\.env (Windows).');
}

// A recursive search reads the .env without naming it: grep -rn "X" . prints .env lines too
// (it happened in fmcinfo, the only mention of .env being a "grep -v ^./.env.example" filter).
// grep -r/-R, rg with hidden or ignored files, and find feeding a reader must leave .env out.
const excludesEnv = (patterns) =>
  patterns.some((p) => {
    const glob = p.replace(/^["']|["']$/g, '').replace(/^!/, '');
    const re = new RegExp(`^${glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`);
    return re.test('.env') && re.test('.env.local');
  });
// Real .env files of the project (a shallow walk), so a search in a folder without one passes.
let envFiles = null;
function realEnvFiles() {
  if (envFiles) return envFiles;
  envFiles = [];
  const walk = (dir, depth) => {
    let entries = [];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isFile() && /^\.env(\.(?!example$)[\w.-]+)?$/.test(e.name)) envFiles.push(full);
      else if (e.isDirectory() && depth < 3 && !['node_modules', '.git', '.venv', 'venv', 'dist', '.angular'].includes(e.name)) walk(full, depth + 1);
    }
  };
  walk(root, 0);
  return envFiles;
}
const insideAny = (dirs) =>
  realEnvFiles().some((f) => dirs.some((d) => {
    const rel = path.relative(d, f);
    return rel && !rel.startsWith('..') && !path.isAbsolute(rel);
  }));
const searchDirs = (words, cwd) => {
  const dirs = words
    .slice(1)
    .filter((w) => w && !w.startsWith('-'))
    .map((w) => path.resolve(cwd, w.replace(/^["']|["']$/g, '')))
    .filter((d) => {
      try {
        return statSync(d).isDirectory();
      } catch {
        return false;
      }
    });
  return dirs.length ? dirs : [cwd];
};
let searchCwd = payload.cwd || root;
for (const segment of segments(text)) {
  const words = segment.split(/\s+/);
  const name = (words.find((w) => !/^[A-Za-z_]\w*=/.test(w)) || '').replace(/^.*[\\/]/, '');
  if (name === 'cd' && words[1]) searchCwd = path.resolve(searchCwd, words[1].replace(/^["']|["']$/g, ''));
  let reads = false;
  let excludes = [];
  if (/^[ef]?grep$/.test(name)) {
    reads = words.some((w) => /^-[A-Za-z]*[rR][A-Za-z]*$/.test(w) || /^--(recursive|dereference-recursive|directories=recurse)$/.test(w) || w === 'recurse');
    excludes = words.flatMap((w, i) => (/^--exclude(-dir)?=/.test(w) ? [w.split('=')[1]] : w === '--exclude' ? [words[i + 1] || ''] : []));
  } else if (name === 'rg' || name === 'ripgrep') {
    reads = words.some((w) => /^(--hidden|--no-ignore|--no-ignore-vcs|--no-ignore-dot|-\.|-u+)$/.test(w));
    excludes = words.flatMap((w, i) => (/^(-g|--glob|--iglob)$/.test(w) ? [words[i + 1] || ''] : /^--i?glob=/.test(w) ? [w.split('=')[1]] : [])).filter((g) => /^["']?!/.test(g));
  }
  if (reads && !excludesEnv(excludes) && insideAny(searchDirs(words, searchCwd))) {
    feedback(`Blocked: this recursive search also reads the real .env, which holds secrets (G06). Use the Grep tool, which skips it, or exclude it: grep -r --exclude='.env*' ... / rg -g '!.env*' ...`);
  }
}
if (/\bfind\b[^|;&]*(-exec(dir)?\s+(grep|cat|head|tail|less|more|sed|awk|strings)\b|\|\s*xargs\s+(\S+\s+)*?(grep|cat|head|tail|less|more|sed|awk|strings)\b)/.test(text)
    && !/(!|-not)\s+-i?(name|path)\s+["']?\*?[./]*\.env/.test(text)
    && insideAny(searchDirs((text.match(/\bfind\b((?:\s+[^\s-][^\s]*)*)/)?.[1] || ' .').trim().split(/\s+/).reduce((a, w) => [...a, w], ['find']), payload.cwd || root))) {
  feedback(`Blocked: find passes every file to a reader, the real .env included (G06). Use the Grep tool, or leave it out: find ... ! -name '.env*' ...`);
}

// Files of the project are written with Write and Edit, not from the shell (H10, H13, G15): only
// those trigger the formatter after every edit (H01, H02), and a shell write on Windows can leave
// CRLF line endings. In fmcinfo a heredoc or a Python one-liner slipped through three times, and
// sed -i was used on the documents. Only in standardized projects. In-place editors (sed -i,
// perl -i, awk -i inplace) and scripts that write files are blocked on any file of the project;
// redirections and tee on code files and Markdown documents; files outside the project
// (scratch, temporary scripts) and logs stay free.
const CODE_FILE = /\.(py|ts|js|mjs|html|scss|css|json|toml|ya?ml|po|xlf|txt)$/i;
const projectRelative = (target, cwd) => {
  const rel = path.relative(root, path.resolve(cwd, target.replace(/^["']|["']$/g, '')));
  return rel === '' || rel.startsWith('..') || path.isAbsolute(rel) ? null : toPosix(rel);
};
const isProjectCode = (target, cwd) => {
  const rel = projectRelative(target, cwd);
  return rel !== null && ((/^(django|angular\/src)\//.test(rel) && CODE_FILE.test(rel)) || /\.md$/i.test(rel));
};
const isProjectFile = (target, cwd) => {
  const rel = projectRelative(target, cwd);
  return rel !== null && !rel.startsWith('.git/');
};
/** Words of a simple command, with quotes removed ("a b" is one word). */
const shellWords = (segment) => [...segment.matchAll(/"((?:\\.|[^"\\])*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);

/** Files an in-place editor would rewrite: sed -i, perl -i, awk -i inplace (the script is not a file). */
function inPlaceTargets(segment) {
  const [first = '', ...rest] = shellWords(segment);
  const name = first.toLowerCase();
  const isSedPerl = /^(sed|perl)$/.test(name) && rest.some((w) => /^-[a-zA-Z]*i/.test(w) || w.startsWith('--in-place'));
  const isAwk = /^g?awk$/.test(name) && rest.some((w, i) => (w === '-i' && rest[i + 1] === 'inplace') || w === '-iinplace');
  if (!isSedPerl && !isAwk) return [];
  const withValue = new Set(['-e', '-f', '--expression', '--file', '-i', '-v']);
  let scriptGiven = false;
  const operands = [];
  for (let i = 0; i < rest.length; i++) {
    const w = rest[i];
    if (['-e', '-f', '--expression', '--file'].includes(w) || /^--(expression|file)=/.test(w) || /^-[a-zA-Z]*e$/.test(w)) scriptGiven = true;
    if (withValue.has(w) && !(isSedPerl && w === '-i')) {
      i++;
      continue;
    }
    if (/^-[a-zA-Z]*e$/.test(w)) {
      i++;
      continue;
    }
    if (!w.startsWith('-')) operands.push(w);
  }
  if (!scriptGiven) operands.shift();
  return operands;
}

if (existsSync(path.join(root, '.claude', 'standards'))) {
  let writeCwd = payload.cwd || root;
  const shellTargets = [];
  for (const segment of segments(text)) {
    const words = segment.split(/\s+/);
    if (words[0] === 'cd' && words[1]) writeCwd = path.resolve(writeCwd, words[1].replace(/^["']|["']$/g, ''));
    for (const m of segment.matchAll(/(?:^|[^<>&\d])>{1,2}\s*([^\s<>|&;]+)/g)) shellTargets.push([m[1], writeCwd, isProjectCode]);
    const name = (words[0] || '').toLowerCase();
    const operands = words.slice(1).filter((w) => !w.startsWith('-'));
    if (name === 'tee') operands.forEach((w) => shellTargets.push([w, writeCwd, isProjectCode]));
    if (/^(set-content|add-content|out-file)$/.test(name)) operands.forEach((w) => shellTargets.push([w, writeCwd, isProjectCode]));
    for (const w of inPlaceTargets(segment)) shellTargets.push([w, writeCwd, isProjectFile]);
  }
  // A script that writes files (python -c, python - <<EOF, node -e): the quoted paths it names.
  // Only when an interpreter runs a script: searching for the words (grep write_text) writes nothing.
  const interpreter = segments(text).some((s) => /^(?:\S*[\\/])?(python3?|py|node|deno|bun|ruby|php|pwsh|powershell)(\.exe)?$/i.test(s.split(/\s+/)[0] || ''));
  if (interpreter && /\b(write_text|write_bytes|writeFileSync|appendFileSync)\b|\bopen\([^)]*["'][wa]\+?["']/.test(text)) {
    for (const m of text.matchAll(/(["'])([^"'\s]+)\1/g)) shellTargets.push([m[2], writeCwd, isProjectFile]);
  }
  const hit = shellTargets.find(([t, cwd, inside]) => inside(t, cwd));
  if (hit) {
    feedback(`Blocked: ${hit[0]} is a file of the project. Change it with the Edit or Write tool, not from the shell (sed, awk, perl, redirections or scripts): only those run the formatter after the edit (H01, H02) and keep LF line endings (G09, G15).`);
  }

  // H13, G15: absolute paths instead of cd, and no variables in front of a command. Quoted strings
  // and heredoc bodies are left out, so a commit message or a file body never trips the check.
  const skeleton = text
    .replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2\s*(?=\n|$)/g, '<<HEREDOC')
    .replace(/"(?:\\.|[^"\\])*"|'[^']*'/g, 'Q');
  const parts = segments(skeleton);
  const first = (parts[0] || '').split(/\s+/)[0].toLowerCase();
  if (parts.length > 1 && ['cd', 'pushd', 'chdir', 'set-location', 'sl'].includes(first)) {
    feedback('Blocked: no cd in front of a command (G15). Use absolute paths or the option of the program: git -C <dir>, npm --prefix <dir>, python <dir>/manage.py.');
  }
  const prefixed = parts.find((s) => /^(?:env\s+(?:-\S+\s+)*)?[A-Za-z_][A-Za-z0-9_]*=\S*\s+\S/.test(s) || /^\$env:[A-Za-z_][A-Za-z0-9_]*\s*=/i.test(s));
  if (prefixed) {
    feedback('Blocked: no variables in front of a command (G15). Django tests: python <project>/django/manage.py test <project>/django --settings=config.settings.test (D55); a value a project needs goes in its settings, not in the command.');
  }
  // G15: a check piped into a filter loses its exit code, and a failure looks green.
  const piped = skeleton.replace(/\d?>&\d/g, ' ').match(/\b(fmc-check\.mjs|check-rules\.mjs|check-production\.mjs|manage\.py\s+test|npm\s(?:[^|;&\n]*\s)?test|ng\s+test|vitest)\b[^|;&\n]*\|(?!\|)/);
  if (piped) {
    feedback(`Blocked: ${piped[1]} piped into a filter (G15): the pipe hides the exit code, and a failed check looks green. Run it alone and read the last line (fmc-check: N passed, N failed, N skipped); fmc-check already prints only the essential lines.`);
  }
}

// .claude/standards/ changes only by copying from the plugin (/fmc:standardizza, /fmc:aggiorna-standard).
// Checked command by command: reading the folder is always fine, and the plugin path elsewhere in
// the line does not unlock a write.
const STANDARDS = /\.claude\/standards\b/;
for (const segment of segments(text)) {
  if (!STANDARDS.test(segment)) continue;
  const words = segment.split(/\s+/).filter((w) => w && !w.startsWith('-'));
  const name = (words[0] || '').toLowerCase();
  const redirectTarget = segment.match(/(?:^|[^0-9&])>{1,2}\s*(\S+)/)?.[1] || '';
  let writes = STANDARDS.test(redirectTarget);
  if (['cp', 'copy-item', 'mv', 'move-item', 'install'].includes(name)) {
    const target = words[words.length - 1];
    const sources = words.slice(1, -1);
    const fromPlugin = ['cp', 'copy-item', 'install'].includes(name) && sources.length > 0 && sources.every((s) => samePath(s).startsWith(pluginPrefix));
    writes = writes || (STANDARDS.test(target) && !fromPlugin) || (name.startsWith('m') && sources.some((s) => STANDARDS.test(s)));
  } else if (WRITE_COMMANDS.test(segment) && !/^(cat|head|tail|grep|rg|ls|find|diff|wc|node|less|more|type|get-content)$/.test(name)) {
    writes = true;
  }
  if (writes) {
    feedback('Blocked: .claude/standards/ is a copy of fmc-standards and is only refreshed by copying from the plugin (cp <plugin>/rules/... .claude/standards/). Change the rule in fmc-standards, or record an exception in PROGETTO.md.');
  }
}

// Committed migrations are never edited from the shell (D29).
// Judged command by command: only one that writes (a redirection, a writing command by name, sed or
// perl -i) and names the migration. Reading it (grep rm 0001_x.py, head 0001_x.py | grep touch) is fine.
for (const segment of segments(text)) {
  const name = (segment.split(/\s+/)[0] || '').replace(/^.*[\\/]/, '').toLowerCase();
  const writes = writesFile(segment) || /^(tee|mv|cp|rm|rmdir|unlink|truncate|dd|install|chmod|chown|touch|set-content|add-content|out-file|new-item|remove-item|move-item|copy-item|rename-item|clear-content)$/.test(name) || (/^(sed|perl)$/.test(name) && /\s-i/.test(segment));
  if (!writes) continue;
  // Taking away the executable bit (G09) changes the mode, not the content: allowed on a committed
  // migration too, like git update-index --chmod=-x, which is not a writing command at all.
  if (name === 'chmod' && /^\s*chmod\s+(?:-[a-zA-Z]+\s+)*(?:[ugoa]*-x|0?[0246]{3})\s/.test(segment) && !/\+x/.test(segment)) continue;
  // A path may be absolute: on Windows with the drive letter (C:/...), backslashes or a short
  // name (RUNNER~1).
  for (const match of segment.matchAll(/[\w.~:\\/-]*migrations[\\/]\d{4}_[\w-]+\.py/g)) {
    // Committed means tracked and not a file added in the index: a new migration that is only
    // staged is still being written, and its own commit must not be refused (B-30 of bartolomeo).
    // A committed migration staged under a new path (git mv of its app) is still committed.
    const inRepo = path.relative(root, path.resolve(root, match[0])).split(path.sep).join('/');
    const inIndex = run('git', ['ls-files', '--error-unmatch', match[0]], { cwd: root });
    const staged = run('git', ['diff', '--cached', '-M', '--name-status', 'HEAD'], { cwd: root });
    const added = (staged.stdout || '').split(/\r?\n/).some((line) => /^A\t/.test(line) && line.slice(2) === inRepo);
    const tracked = { ok: inIndex.ok && !added };
    // The one D29 exception (an import of project code replaced with an identical copy of the
    // function) cannot be checked in a shell command: it goes through Edit, which guard.mjs checks
    // and turns into a question for the user.
    if (tracked.ok) feedback(`Blocked: ${match[0]} is a committed migration and must not be edited by hand. Create a new migration instead (D29). The only exception, replacing an import of project code with an identical copy of the function, is made with the Edit tool, which asks the user.`);
  }
}

// Secrets written through a command.
const secret = findSecret(command);
if (secret) feedback(`Blocked: the command contains what looks like a ${secret}. Secrets go only in .env (G06).`);

// --- 3. Production (H06) -----------------------------------------------------------------
// Anything that reaches the server or the image registry waits for the user's yes.
for (const segment of segments(text)) {
  const name = (segment.split(/\s+/)[0] || '').replace(/^.*[\\/]/, '').toLowerCase();
  const remoteCopy = name === 'rsync' && /\s[\w.-]+@?[\w.-]*:/.test(segment);
  // update-site.sh counts only when it is run (directly, or through sh/bash/sudo), not when it is
  // searched for, listed or read (find -name update-site.sh, cat update-site.sh, grep ...).
  // bash -n only checks the syntax.
  const runsUpdateSite = /^(?:(?:sudo|bash|sh)\s+(?:-\S+\s+)*)?(?:\S*\/)?update-site\.sh\b/.test(segment.trim()) && !/^(?:sudo\s+)?(?:bash|sh)\s+(?:-\S+\s+)*-n\b/.test(segment.trim());
  if (['ssh', 'scp', 'sftp'].includes(name) || remoteCopy || runsUpdateSite || /^docker\s+(push|login)\b/.test(segment)) {
    ask(`"${segment.slice(0, 80)}" reaches the production server or registry (H06): confirm with the user first. Never in autonomous mode (Q08).`);
  }
}

// --- 4. Git ------------------------------------------------------------------------------
// Files go into a commit one by one, named in the command (Q03): not from a list built by another
// command (xargs, $(...)), and not with commit -a, which takes every changed tracked file.
if (/\bxargs\b[^|;&]*\bgit\b[^|;&]*\badd\b/.test(text) || /\bgit\s+(?:-C\s+\S+\s+)?add\b[^|;&]*(\$\(|`)/.test(text)) {
  feedback('Blocked: name the files in git add one by one, the same ones you listed to the user (Q03). A list built by another command (xargs, $(...)) can pick up files nobody reviewed.');
}
// Q24 and Q26 protect the main of this project only. A git command can work on another repository
// (git -C ../fmc-django push, or cd ../fmc-ui && git push): its main is not checked against this
// project's plan and verifications, but still asks for confirmation like any push to main.
const toplevel = (dir) => {
  const posixDrive = isWindows ? dir.replace(/^\/([a-zA-Z])\//, '$1:/') : dir;
  const res = run('git', ['-C', posixDrive, 'rev-parse', '--show-toplevel'], { cwd: root });
  return res.ok ? path.resolve(res.output.trim().replace(/^\/([a-zA-Z])\//, isWindows ? '$1:/' : '/$1/')) : null;
};
const sameDir = (a, b) => (isWindows ? a.toLowerCase() === b.toLowerCase() : a === b);
const projectTop = toplevel(root);
let workDir = payload.cwd || root;
let otherRepo = false;
/** owner/repo of a GitHub URL or "owner/repo" string, lower case; '' when it is not one. */
const githubSlug = (value) => {
  const m = String(value || '').trim().replace(/\.git$/, '').match(/(?:github\.com[/:])?([\w.-]+)\/([\w.-]+?)(?:\/pull\/\d+.*)?$/i);
  return m ? `${m[1]}/${m[2]}`.toLowerCase() : '';
};
// The GitHub repository of the project (origin), to tell its main from the main of another repository.
const projectSlug = projectTop ? githubSlug(run('git', ['remote', 'get-url', 'origin'], { cwd: projectTop }).output) : '';
/** Q24, Q26 only for the project's repository: true when the command goes to another GitHub repository. */
function targetsOtherGithubRepo(segment, repoTop) {
  if (!projectSlug) return false;
  const gh = segment.match(/^\s*gh\b/) && (segment.match(/\s(?:--repo|-R)[=\s]+("[^"]+"|'[^']+'|\S+)/) || segment.match(/\s(https?:\/\/github\.com\/\S+\/pull\/\d+)/));
  if (gh) return githubSlug(unquote(gh[1])) !== projectSlug;
  const push = segment.match(/^\s*git\s+(?:-C\s+\S+\s+|-c\s+\S+\s+)*push\s+(?:-\S+\s+)*([^\s-]\S*)/);
  if (push && repoTop) {
    const remote = push[1];
    const url = /[:/]/.test(remote) ? remote : run('git', ['remote', 'get-url', remote], { cwd: repoTop }).output;
    // Only a GitHub remote counts: a local path or another host is not a GitHub repository.
    const slug = /github\.com/i.test(url) ? githubSlug(url) : '';
    return Boolean(slug) && slug !== projectSlug;
  }
  return false;
}
const packagesAllowed = mayChangePackages(root);
const PACKAGE_WRITERS = /^(tee|mv|cp|rm|rmdir|unlink|truncate|dd|touch|chmod|chown|set-content|add-content|out-file|new-item|remove-item|move-item|copy-item|rename-item|clear-content)$/;
const unquote = (w) => w.replace(/^["']|["']$/g, '');

for (const segment of segments(text)) {
  const cd = segment.match(/^\s*cd\s+("[^"]+"|'[^']+'|\S+)\s*$/);
  if (cd) workDir = path.resolve(workDir, unquote(cd[1]).replace(isWindows ? /^\/([a-zA-Z])\// : /^$/, '$1:/'));
  const dashC = segment.match(/^\s*git\s+-C\s+("[^"]+"|'[^']+'|\S+)/);
  const repoDir = dashC ? path.resolve(workDir, unquote(dashC[1]).replace(isWindows ? /^\/([a-zA-Z])\// : /^$/, '$1:/')) : workDir;
  const repoTop = /^\s*(git|gh)\b/.test(segment) ? toplevel(repoDir) : null;
  otherRepo = Boolean(projectTop && repoTop && !sameDir(projectTop, repoTop)) || targetsOtherGithubRepo(segment, repoTop);
  // K05: in a project that does not develop the shared packages, their repositories are read-only.
  if (!packagesAllowed) {
    const words = segment.replace(/^\s*(?:[A-Za-z_]\w*=\S*\s+)*/, '').split(/\s+/);
    const name = (words[0] || '').toLowerCase().replace(/^.*[\\/]/, '').replace(/^["']|["']$/g, '');
    let pkg = '';
    if (name === 'git' && repoTop && otherRepo) {
      const { sub, args } = gitCall(words);
      if (!READ_GIT.has(sub) || gitChanges(sub, args)) pkg = fmcPackageOf(repoTop);
    } else if (writesFile(segment) || PACKAGE_WRITERS.test(name) || /^(sed|perl)$/.test(name) && /\s-i/.test(segment)) {
      const targets = words.slice(1).map((w) => unquote(w.replace(/^\d?>{1,2}/, ''))).filter((w) => w && !w.startsWith('-'));
      pkg = targets.map((w) => fmcPackageOf(path.resolve(workDir, w))).find(Boolean) || '';
    }
    if (pkg) feedback(`Blocked: this command changes the shared package ${pkg}, which changes only in its own repository, from the projects that develop it ("developsPackages": true in .claude/fmc.json, K05). Tell the user what should change and why; the user changes the package.`);
  }
  // A pull request merged from the terminal lands on main like a push (Q24).
  if (/^\s*gh\s+pr\s+merge\b/.test(segment)) {
    requireVerified('HEAD');
    ask('Merging a pull request into main: confirm that the user tested and approved this work for main (Q14).');
  }
  if (!/^\s*git\b/.test(segment)) continue;
  const args = segment.replace(/^\s*git\s+(?:-C\s+\S+\s+|-c\s+\S+\s+)*/, '');

  if (/^add\b/.test(args) && /(\s-A\b|\s--all\b|\s\.\s*$|\s\.\/?\s*$|\s:\/\s*$|\s-u\b|\s--update\b)/.test(` ${args.slice(3)} `)) {
    feedback('Blocked: add the files one by one, the same ones you listed to the user before the commit (Q03). git add -A, -u and "." can pick up files nobody reviewed.');
  }
  // Q26, C12: the executor stops before the push; the coordinator pushes after the user's approval.
  if (/^push\b/.test(args) && /(^|:)executor$/.test(agent)) {
    feedback('Blocked: fmc:executor stops before the push (Q26). Close the branch, write it in HANDOFF.md and return: the coordinator pushes the branch after the user approves the macro-part.');
  }
  if (/^push\b/.test(args) && /(\s--force\b|\s-f\b|\s--force-with-lease\b|\s\+\S)/.test(` ${args} `)) {
    feedback('Blocked: force push rewrites shared history. Push a new commit instead.');
  }
  // H06: tags start the production build (P06).
  // Only when a tag is really created or deleted: git tag <name>, -a, -s, -d, -f; listing reads.
  if (/^tag\b/.test(args) && gitChanges('tag', args.replace(/^tag\s*/, '').split(/\s+/).filter(Boolean))) {
    ask('Creating or deleting a tag can start the production build (P06): confirm that the user approved this release.');
  }
  // A release tag is release-YYYY-MM-DD-HHMM; a branch such as release-0.13.0 is not one.
  if (/^push\b/.test(args) && /(\s--tags\b|\s--follow-tags\b|refs\/tags\/|\s(?:\S+:)?release-\d{4}-\d{2}-\d{2}-\d{4}\b)/.test(` ${args}`)) {
    ask('Pushing a tag starts the build of the production images (P06): confirm that the user approved this release.');
  }
  if (/^push\b/.test(args)) {
    const current = run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: repoTop || root }).output;
    if (/\b(main|master)\b/.test(args) || (!/\s\S+\s+\S+/.test(` ${args.slice(4)}`) && /^(main|master)$/.test(current))) {
      // What reaches main: the left side of "branch:main", otherwise main itself (or HEAD when on main).
      const refspec = args.match(/\s(\S+):(?:refs\/heads\/)?(?:main|master)\b/);
      requireVerified(refspec ? refspec[1] : /\b(main|master)\b/.test(args) ? args.match(/\b(main|master)\b/)[1] : 'HEAD');
      ask('Push to main: confirm that the user approved this change for main.');
    }
  }
  if (/^merge\b/.test(args) && !/\s--(abort|continue|quit)\b/.test(` ${args}`)) {
    const current = run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: repoTop || root }).output;
    if (/^(main|master)$/.test(current)) {
      const source = args.replace(/^merge\s*/, '').split(/\s+/).filter((w) => w && !w.startsWith('-') && !/^["']/.test(w)).pop();
      if (source) requireVerified(source);
      ask('Merge into main: confirm that the user tested and approved this work for main (Q14).');
    }
  }
  if (/^commit\b/.test(args) && /\s(--all\b|-(?!-)[A-Za-z]*a[A-Za-z]*\b)/.test(` ${args.replace(/(["'])(?:\\.|(?!\1).)*\1/g, '""')}`)) {
    feedback('Blocked: git commit -a takes every changed file. Add the files one by one with git add, then commit (Q03).');
  }
  if (/^commit\b/.test(args)) {
    const current = run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: repoTop || root }).output;
    if (/^(main|master)$/.test(current)) ask('Commit on main: confirm that the user saw the files and the message (Q03).');
  }
  if (/^(reset\s+--hard|clean\s+-\w*f|checkout\s+--\s|checkout\s+\.\s*$|restore\s+(?!--staged)|stash\s+(drop|clear)|branch\s+-D|rebase)\b/.test(args)) {
    ask(`"git ${args.split(/\s+/).slice(0, 2).join(' ')}" can throw away work: confirm with the user first.`);
  }
}

process.exit(0);
