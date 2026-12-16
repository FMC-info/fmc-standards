// Agents log (Strumenti X43): one JSON line per event in .claude/agents-log.jsonl of the project
// (outside Git), so agents-report.mjs can say which agents are used, how long they take, how many
// tools they call, how often they fail and how often they are resumed for a fix.
// Only in projects under fmc-standards (.claude/standards/). Never blocks anything: errors are ignored.
//
// Hooks (hooks.json):
//   PostToolUse on Agent|Task          node agents-log.mjs call     -> event "call"
//   PostToolUseFailure on Agent|Task   node agents-log.mjs failed   -> event "failed"
//   PostToolUse on SendMessage         node agents-log.mjs resume   -> event "resume"
// agents-tracker.mjs writes the "stop" event (SubagentStop), with the duration from SubagentStart.
//
// Claude Code gives the Agent tool's result totalDurationMs, totalToolUseCount and usage; its
// totalTokens counts only the agent's last request, so tokens are an indication, not a total (Q51).

import path from 'node:path';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { projectDir, readPayload } from './lib.mjs';

const MAX_BYTES = 2 * 1024 * 1024;

/** model and effort written in the frontmatter of an fmc agent (fmc:reviewer -> agents/reviewer.md). */
export function agentDefaults(type) {
  const name = String(type || '').replace(/^fmc:/, '');
  if (!/^[\w-]+$/.test(name) || !String(type).startsWith('fmc:')) return {};
  const file = path.join(import.meta.dirname, '..', 'agents', `${name}.md`);
  if (!existsSync(file)) return {};
  const head = readFileSync(file, 'utf8').split(/^---\s*$/m)[1] || '';
  return {
    model: (head.match(/^model:\s*(\S+)/m) || [])[1],
    effort: (head.match(/^effort:\s*(\S+)/m) || [])[1],
  };
}

/** Append one event to the project's log (rotated to .1 past 2 MB). Never throws. */
export function logEvent(root, event) {
  try {
    if (!existsSync(path.join(root, '.claude', 'standards'))) return;
    const dir = path.join(root, '.claude');
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'agents-log.jsonl');
    if (existsSync(file) && statSync(file).size > MAX_BYTES) renameSync(file, `${file}.1`);
    appendFileSync(file, `${JSON.stringify({ time: new Date().toISOString(), ...event })}\n`);
  } catch {
    // the log is a convenience: never stop the session for it
  }
}

/** Sum of the token counts in a usage object ({input_tokens, output_tokens, cache_*}). */
const tokensOf = (usage) =>
  usage && typeof usage === 'object' ? Object.entries(usage).filter(([k, v]) => /tokens/.test(k) && typeof v === 'number').reduce((n, [, v]) => n + v, 0) : undefined;

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  try {
    const payload = readPayload();
    const root = projectDir(payload);
    const mode = process.argv[2];
    const input = payload.tool_input || {};
    const response = typeof payload.tool_response === 'object' && payload.tool_response ? payload.tool_response : {};
    if (mode === 'call' || mode === 'failed') {
      const type = input.subagent_type || 'general-purpose';
      const defaults = agentDefaults(type);
      logEvent(root, {
        event: mode === 'failed' ? 'failed' : 'call',
        agentType: type,
        agentId: response.agentId || response.agent_id || undefined,
        model: input.model || defaults.model,
        effort: input.effort || defaults.effort,
        background: Boolean(input.run_in_background) || undefined,
        durationMs: response.totalDurationMs,
        toolUses: response.totalToolUseCount,
        tokens: tokensOf(response.usage),
        error: mode === 'failed' ? String(payload.error || response.error || '').split('\n')[0].slice(0, 200) : undefined,
      });
    } else if (mode === 'resume') {
      logEvent(root, { event: 'resume', to: input.to || input.recipient });
    }
  } catch {
    // ignore
  }
  process.exit(0);
}
