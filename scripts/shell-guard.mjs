// PreToolUse guard for Bash and PowerShell (rules H03, Q03, G06, D29).
// guard.mjs covers the file-editing tools; this one covers what a shell command could do instead:
// - read-only agents (explorer, architect, reviewer, auditor, updater) may only run reading commands;
// - nobody reads or writes the real .env, rewrites .claude/standards/ or edits committed migrations;
// - commits add files one by one, never `git add -A`; no force push; anything that touches main,
//   throws work away or reaches production (tags, ssh, update-site.sh, docker push) is shown to the
//   user for approval first.
// The checks are heuristics on the command text: they stop accidents, not a determined attacker.

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { feedback, projectDir, readPayload, run, toPosix } from './lib.mjs';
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
    if (flags.some((f) => /^(-[dDmMcCfu]+|--(delete|move|copy|force|set-upstream-to|unset-upstream|edit-description|create-reflog|track|no-track|annotate|sign|message|file))(=|$)/.test(f))) {
      return `git ${sub} with ${flags.join(' ')} changes refs`;
    }
    const listing = flags.some((f) => /^(-l|--list|--contains|--no-contains|--merged|--no-merged|--points-at|--sort|--format|-n\d*|--column)(=|$)/.test(f));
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

/** Output redirection to a file (2>&1 and >/dev/null are fine). */
const writesFile = (s) => /(^|[^0-9&])>{1,2}\s*(?!&|\/dev\/null|\$null|nul\b)[^\s]/i.test(s.replace(/\d?>&\d/g, ''));

const WRITE_COMMANDS = /\b(tee|sed\s+-i|perl\s+-i|mv|cp|rm|rmdir|unlink|truncate|dd|install|chmod|chown|touch|Set-Content|Add-Content|Out-File|New-Item|Remove-Item|Move-Item|Copy-Item|Rename-Item|Clear-Content)\b/i;
const changesFiles = (s) => writesFile(s) || WRITE_COMMANDS.test(s);

// --- 1. Read-only agents -----------------------------------------------------------------
const READ_ONLY_AGENTS = /(^|:)(explorer|architect|reviewer|auditor|updater)$/;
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
  for (const segment of [outer, ...inner].flatMap(segments)) {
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
  process.exit(0);
}

/**
 * Q24: main receives only work that /fmc:verifica has checked, exactly as it is.
 * /fmc:verifica writes "Ultima verifica: <ref> <commit> <date> <result>" in HANDOFF.md; the content
 * going to main must be identical to that commit (HANDOFF.md aside, since the line itself lives there)
 * and the result must be PULITO or SOLO AVVISI. Only in projects under the rules (.claude/standards/).
 */
function requireVerified(target, source = target) {
  if (!existsSync(path.join(root, '.claude', 'standards'))) return;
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
if (/(^|[\s'"=/\\(])\.env(\.(?!example\b)[\w.-]+)?(?=$|[\s'";|&)<>])/.test(withoutCommitMessages(text))) {
  feedback('Blocked: the command touches a real .env file, which holds secrets and only the user reads or edits. Use .env.example, or ask the user for the value you need (G06).');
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

// Committed migrations are never edited by hand (D29).
if (changesFiles(text)) {
  for (const match of text.matchAll(/[\w./-]*migrations\/\d{4}_[\w-]+\.py/g)) {
    const tracked = run('git', ['ls-files', '--error-unmatch', match[0]], { cwd: root });
    if (tracked.ok) feedback(`Blocked: ${match[0]} is a committed migration and must not be edited by hand. Create a new migration instead (D29).`);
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
  const runsUpdateSite = /^(?:(?:sudo|bash|sh)\s+(?:-\S+\s+)*)?(?:\S*\/)?update-site\.sh\b/.test(segment.trim());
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
for (const segment of segments(text)) {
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
  if (/^push\b/.test(args) && /(\s--force\b|\s-f\b|\s--force-with-lease\b|\s\+\S)/.test(` ${args} `)) {
    feedback('Blocked: force push rewrites shared history. Push a new commit instead.');
  }
  // H06: tags start the production build (P06).
  if (/^tag\b/.test(args) && !/^tag\s*$|^tag\s+(-l|--list|-n\d*|--contains|--points-at|-v|--verify)\b/.test(args)) {
    ask('Creating or deleting a tag can start the production build (P06): confirm that the user approved this release.');
  }
  if (/^push\b/.test(args) && /(\s--tags\b|\s--follow-tags\b|refs\/tags\/|\srelease-\S+)/.test(` ${args}`)) {
    ask('Pushing a tag starts the build of the production images (P06): confirm that the user approved this release.');
  }
  if (/^push\b/.test(args)) {
    const current = run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root }).output;
    if (/\b(main|master)\b/.test(args) || (!/\s\S+\s+\S+/.test(` ${args.slice(4)}`) && /^(main|master)$/.test(current))) {
      // What reaches main: the left side of "branch:main", otherwise main itself (or HEAD when on main).
      const refspec = args.match(/\s(\S+):(?:refs\/heads\/)?(?:main|master)\b/);
      requireVerified(refspec ? refspec[1] : /\b(main|master)\b/.test(args) ? args.match(/\b(main|master)\b/)[1] : 'HEAD');
      ask('Push to main: confirm that the user approved this change for main.');
    }
  }
  if (/^merge\b/.test(args) && !/\s--(abort|continue|quit)\b/.test(` ${args}`)) {
    const current = run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root }).output;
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
    const current = run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root }).output;
    if (/^(main|master)$/.test(current)) ask('Commit on main: confirm that the user saw the files and the message (Q03).');
  }
  if (/^(reset\s+--hard|clean\s+-\w*f|checkout\s+--\s|checkout\s+\.\s*$|restore\s+(?!--staged)|stash\s+(drop|clear)|branch\s+-D|rebase)\b/.test(args)) {
    ask(`"git ${args.split(/\s+/).slice(0, 2).join(' ')}" can throw away work: confirm with the user first.`);
  }
}

process.exit(0);
