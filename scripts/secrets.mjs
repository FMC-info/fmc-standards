// Patterns of secrets that must never be written into code or commands (rule G06).
// Shared by guard.mjs (file edits) and shell-guard.mjs (shell commands).

// A name that says it is secret: password, token, secret, API key, private key...
// Names that say they are public (siteKey, publicKey, consentPublicKey) are not secrets.
const SECRET_NAME = String.raw`(?:[A-Za-z_]*(?:PASSWORD|PASSWD|SECRET|TOKEN|API_?KEY|PRIVATE_?KEY|ACCESS_?KEY|AUTH_?KEY)[A-Za-z_]*|[a-z][A-Za-z]*(?:Password|Passwd|Secret|Token|ApiKey|PrivateKey|AccessKey|AuthKey)[A-Za-z]*|password|passwd|secret|token|apiKey|api_key)`;
const PUBLIC_NAME = /public|site_?key|sitekey|placeholder|example|_url|url\b|label|hint|field|name\b|length|min|max/i;

export const SECRET_PATTERNS = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'private key'],
  [/\b(ghp|gho|ghs|ghu)_[A-Za-z0-9]{30,}/, 'GitHub token'],
  [/\bgithub_pat_[A-Za-z0-9_]{30,}/, 'GitHub token'],
  [/\bsk-[A-Za-z0-9_-]{20,}/, 'API key'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'AWS access key'],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/, 'Slack token'],
  [/\bAIza[0-9A-Za-z_-]{35}\b/, 'Google API key'],
];

// NAME = "value" / NAME: 'value' (code, YAML, JSON) and NAME=value without quotes at the start of a
// line or after export (.env-like files, shell commands, Dockerfiles).
const ASSIGNMENT = new RegExp(String.raw`\b(${SECRET_NAME})\s*[:=]\s*['"]([^'"\s]{8,})['"]`, 'g');
const UNQUOTED = new RegExp(String.raw`(?:^|\n|;|&&|['"]|\bexport\s+|\bENV\s+|\bset\s+)\s*(${SECRET_NAME})=([^\s'"#;&|$()[\]{}]{12,})(?=\s|$|['"])`, 'g');

// Values that are clearly fake or that read the real value from somewhere else.
const NOT_A_SECRET = /^(config|env|os\.|process\.|\$|\{|<|%|xxx|changeme|your[-_])|(^|[-_.])(ci|test|tests|testing|dummy|fake|example|sample|placeholder|not-?a-?real|cambia|genera|password|passwd|secret|token|chiave)([-_.]|$)/i;

/** Return the label of the first secret found in the text, or null. */
export function findSecret(text) {
  for (const [pattern, label] of SECRET_PATTERNS) {
    if (pattern.test(text)) return label;
  }
  for (const match of [...String(text).matchAll(ASSIGNMENT), ...String(text).matchAll(UNQUOTED)]) {
    const [, name, value] = match;
    if (PUBLIC_NAME.test(name) || NOT_A_SECRET.test(value)) continue;
    return 'hard-coded secret';
  }
  return null;
}

/**
 * Files where fake credentials are expected: tests, test helpers, factories, fixtures,
 * .env.example. Real secrets still may not go there (the token patterns above always apply).
 */
export const TEST_FILE = /(\.env\.example$|(^|\/)tests?\/|(^|\/)test_[^/]*\.py$|_test\.py$|\.spec\.ts$|(^|\/)(testing|factories|conftest)\.py$|(^|\/)fixtures\/)/;
