// Checks the stops an executor wrote in HANDOFF.md (Q57). A stop is a line
//   - Fermata <CODE>: <reason>
// In the maintenance profile (C24) only serious stops are allowed:
//   TEST        a test still red after 3 attempts
//   MIGRAZIONE  a destructive migration
//   D29         a D29 fix of a committed migration not confirmed by the user
//   SICUREZZA   a serious security finding not fixed
//   INVARIANTE  a serious finding on a domain invariant not fixed
//   CI          CI red after a fix
// In a first standardization two more are allowed: DOMANDA (a new question that changes the
// result) and DEROGA (a new exception in PROGETTO.md or a rule in skipRules).
// Any other stop is refused: the coordinator decides it with the most prudent proposal, writes it
// in the summary as "decided on its own, to review" and restarts the executor.
//
// Usage (from the project root): node stop-check.mjs [--profile manutenzione] [--json]
// Exit codes: 0 no stop or only allowed stops, 1 at least one refused stop.

import path from 'node:path';
import { existsSync, readFileSync } from 'node:fs';

export const SERIOUS = ['TEST', 'MIGRAZIONE', 'D29', 'SICUREZZA', 'INVARIANTE', 'CI'];
export const FIRST_ROUND = [...SERIOUS, 'DOMANDA', 'DEROGA'];

/** Stops written in a HANDOFF.md text: [{code, reason, line}], code '' when missing. */
export function stopsIn(text) {
  return String(text)
    .split(/\r?\n/)
    .map((line, i) => ({ line: i + 1, match: line.match(/^\s*[-*]\s*Fermata\b\s*([A-Za-z0-9]*)\s*:?\s*(.*)$/i) }))
    .filter((x) => x.match)
    .map(({ line, match }) => ({ code: match[1].toUpperCase(), reason: match[2].trim(), line }));
}

const args = process.argv.slice(2);
if (import.meta.filename && path.resolve(process.argv[1] || '') === import.meta.filename) {
  const maintenance = args.includes('--profile') && args[args.indexOf('--profile') + 1] === 'manutenzione';
  const allowed = maintenance ? SERIOUS : FIRST_ROUND;
  const file = path.join(process.cwd(), 'HANDOFF.md');
  const stops = existsSync(file) ? stopsIn(readFileSync(file, 'utf8')) : [];
  const result = stops.map((s) => ({ ...s, allowed: allowed.includes(s.code) }));
  const refused = result.filter((s) => !s.allowed);
  if (args.includes('--json')) process.stdout.write(`${JSON.stringify({ profile: maintenance ? 'manutenzione' : 'prima standardizzazione', allowed, stops: result }, null, 2)}\n`);
  else {
    const out = result.map((s) => `${s.allowed ? 'stop   ' : 'REFUSED'} HANDOFF.md:${s.line} ${s.code || '(no code)'}: ${s.reason}`);
    out.push(`stop-check: ${stops.length ? `${result.length - refused.length} allowed, ${refused.length} refused` : 'no stop'} (${maintenance ? 'maintenance profile' : 'first standardization'}; allowed: ${allowed.join(', ')})`);
    if (refused.length) out.push('Refused stops are decided with the most prudent proposal, listed in the summary as decided on its own, and the executor restarts.');
    process.stdout.write(`${out.join('\n')}\n`);
  }
  process.exitCode = refused.length ? 1 : 0;
}
