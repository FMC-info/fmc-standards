// Summary of the agents log (Strumenti X43): per agent type, how many runs, failures and
// resumes for a fix (SendMessage), average duration and tools used, tokens as an indication only
// (Claude Code reports the last request of an agent, not its total: Q51).
//
// Usage (from the project root): node agents-report.mjs [--since YYYY-MM-DD] [--json]
// Reads .claude/agents-log.jsonl and the rotated .claude/agents-log.jsonl.1.
// Exit codes: 0 report written, 1 no log yet.

import path from 'node:path';
import { existsSync, readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const json = args.includes('--json');
const since = args.includes('--since') ? args[args.indexOf('--since') + 1] : null;
const root = process.cwd();
const files = ['agents-log.jsonl.1', 'agents-log.jsonl'].map((f) => path.join(root, '.claude', f)).filter(existsSync);

if (!files.length) {
  process.stdout.write('agents-report: no agents log yet (.claude/agents-log.jsonl is written while agents run)\n');
  process.exit(1);
}

const events = files
  .flatMap((file) => readFileSync(file, 'utf8').split(/\r?\n/))
  .filter(Boolean)
  .map((line) => {
    try {
      return JSON.parse(line);
    } catch {
      return null;
    }
  })
  .filter((e) => e && (!since || String(e.time).slice(0, 10) >= since));

// agent id -> type, to attribute resumes (SendMessage to an agent id) to an agent type.
const typeOfId = new Map(events.filter((e) => e.agentId && e.agentType).map((e) => [e.agentId, e.agentType]));
const stats = new Map();
const of = (type) => {
  if (!stats.has(type)) stats.set(type, { calls: 0, stops: 0, failures: 0, resumes: 0, durations: [], toolUses: [], tokens: [], models: new Map(), efforts: new Map() });
  return stats.get(type);
};
const count = (map, key) => key && map.set(key, (map.get(key) || 0) + 1);
const avg = (list) => (list.length ? Math.round(list.reduce((a, b) => a + b, 0) / list.length) : null);
const most = (map) => [...map.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k)[0] || null;

for (const e of events) {
  if (e.event === 'call' || e.event === 'failed') {
    const s = of(e.agentType || 'unknown');
    s.calls++;
    if (e.event === 'failed') s.failures++;
    if (typeof e.durationMs === 'number') s.durations.push(e.durationMs);
    if (typeof e.toolUses === 'number') s.toolUses.push(e.toolUses);
    if (typeof e.tokens === 'number') s.tokens.push(e.tokens);
    count(s.models, e.model);
    count(s.efforts, e.effort);
  } else if (e.event === 'stop') {
    const s = of(e.agentType || 'unknown');
    s.stops++;
    // Background agents: the call returns at once, the duration comes from the stop.
    if (typeof e.durationMs === 'number' && !s.durations.length) s.durations.push(e.durationMs);
  } else if (e.event === 'resume') {
    of(typeOfId.get(e.to) || 'unknown').resumes++;
  }
}

const rows = [...stats.entries()]
  .map(([type, s]) => ({
    agent: type,
    runs: Math.max(s.calls, s.stops),
    failures: s.failures,
    resumes: s.resumes,
    avgSeconds: avg(s.durations) === null ? null : Math.round(avg(s.durations) / 1000),
    avgToolUses: avg(s.toolUses),
    avgTokensIndicative: avg(s.tokens),
    model: most(s.models),
    effort: most(s.efforts),
  }))
  .sort((a, b) => b.runs - a.runs);

if (json) process.stdout.write(`${JSON.stringify({ since, events: events.length, agents: rows }, null, 2)}\n`);
else {
  const out = [`agents-report: ${events.length} events${since ? ` since ${since}` : ''}`];
  out.push('agent                     runs  fail  resume  avg s  avg tools  model/effort');
  for (const r of rows) {
    out.push(
      `${r.agent.padEnd(25)} ${String(r.runs).padStart(4)}  ${String(r.failures).padStart(4)}  ${String(r.resumes).padStart(6)}  ${String(r.avgSeconds ?? '-').padStart(5)}  ${String(r.avgToolUses ?? '-').padStart(9)}  ${r.model || '-'}/${r.effort || '-'}`,
    );
  }
  out.push('Tokens are not totals (Claude Code reports only the last request of an agent): use time and tools as the cost.');
  process.stdout.write(`${out.join('\n')}\n`);
}
