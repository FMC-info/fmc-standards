// SubagentStart / SubagentStop: keeps the list of subagents running in each session,
// so the end-of-reply tests (stop-tests.mjs) can wait while an agent is still writing files.
// At SubagentStop it also writes the "stop" event of the agents log (agents-log.mjs, X43):
// type, duration since SubagentStart and the first line of the agent's last message.
// Usage from hooks.json: node agents-tracker.mjs start | stop

import path from 'node:path';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { logEvent } from './agents-log.mjs';
import { dataDir, projectDir, readPayload } from './lib.mjs';

/** File holding the running agents of a session: { "<agent_id>": <start time ms> }. */
export function agentsFile(sessionId) {
  return path.join(dataDir(), `agents-${String(sessionId || 'default').replace(/[^\w-]/g, '_')}.json`);
}

/** Agents started less than `maxAgeMs` ago and not stopped yet (a crashed agent expires). */
export function runningAgents(sessionId, maxAgeMs = 2 * 60 * 60 * 1000) {
  const file = agentsFile(sessionId);
  if (!existsSync(file)) return [];
  try {
    const now = Date.now();
    return Object.entries(JSON.parse(readFileSync(file, 'utf8')))
      .filter(([, started]) => now - started < maxAgeMs)
      .map(([id]) => id);
  } catch {
    return [];
  }
}

function update(sessionId, change) {
  const file = agentsFile(sessionId);
  let agents = {};
  try {
    agents = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    agents = {};
  }
  change(agents);
  // Write then rename, so a parallel hook never reads half a file.
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(agents));
  renameSync(temp, file);
}

// Run only when executed directly, not when imported by stop-tests.mjs.
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const payload = readPayload();
  const id = payload.agent_id || `unknown-${Date.now()}`;
  const mode = process.argv[2];
  let startedAt = null;
  update(payload.session_id, (agents) => {
    if (mode === 'start') agents[id] = Date.now();
    else {
      startedAt = agents[id] ?? null;
      delete agents[id];
    }
  });
  if (mode === 'stop') {
    const last = String(payload.last_assistant_message || '').split(/\r?\n/).find((l) => l.trim()) || '';
    logEvent(projectDir(payload), {
      event: 'stop',
      agentType: payload.agent_type,
      agentId: payload.agent_id,
      durationMs: startedAt ? Date.now() - startedAt : undefined,
      last: last.trim().slice(0, 160) || undefined,
    });
  }
  process.exit(0);
}
