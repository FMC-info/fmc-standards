// PreToolUse guard (rule H03): blocks edits that the FMC rules never allow,
// so they do not depend on Claude remembering the rules.

import path from 'node:path';
import { feedback, projectDir, readPayload, run, toPosix } from './lib.mjs';

const payload = readPayload();
const input = payload.tool_input || {};
const file = toPosix(input.file_path || input.notebook_path || '');
if (!file) process.exit(0);

const name = path.posix.basename(file);
const root = projectDir(payload);

// 1. Real .env files hold secrets: only the user edits them. .env.example is allowed.
if (/^\.env(\..+)?$/.test(name) && name !== '.env.example') {
  feedback(`Blocked: ${name} holds real secrets and only the user edits it. Add new variables to .env.example with a comment and tell the user which values to set.`);
}

// 2. Rules copied into the project change only through /fmc:aggiorna-standard.
if (/(^|\/)\.claude\/standards\//.test(file)) {
  feedback('Blocked: .claude/standards/ is a copy of fmc-standards. Change the rule in the fmc-standards repository, or record an exception in PROGETTO.md.');
}

// 3. Committed migrations are never edited by hand (D29). A migration that is not
//    committed yet (e.g. a new data migration created with --empty) can be edited.
if (/\/migrations\/\d{4}_[^/]+\.py$/.test(file)) {
  const tracked = run('git', ['ls-files', '--error-unmatch', file], { cwd: root });
  if (tracked.ok) {
    feedback('Blocked: this migration is already committed and must not be edited by hand. Create a new migration with makemigrations instead.');
  }
}

// 4. Secrets written into code.
const texts = [input.content, input.new_string, input.new_source, ...(input.edits || []).map((e) => e.new_string)].filter(Boolean);
const secretPatterns = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'private key'],
  [/\b(ghp|gho|ghs|ghu)_[A-Za-z0-9]{30,}/, 'GitHub token'],
  [/\bgithub_pat_[A-Za-z0-9_]{30,}/, 'GitHub token'],
  [/\bsk-[A-Za-z0-9_-]{20,}/, 'API key'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'AWS access key'],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/, 'Slack token'],
  [/\b(SECRET_KEY|PASSWORD|PASSWD|API_KEY|TOKEN)\s*[:=]\s*['"][^'"\s]{8,}['"]/i, 'hard-coded secret'],
];
const isExample = /\.env\.example$|\/tests?\/|test_[^/]*\.py$|\.spec\.ts$/.test(file);
if (!isExample) {
  for (const text of texts) {
    for (const [pattern, label] of secretPatterns) {
      if (pattern.test(text)) {
        feedback(`Blocked: the change contains what looks like a ${label}. Secrets go only in .env and are read through config/settings/ (rule G06).`);
      }
    }
  }
}

process.exit(0);
