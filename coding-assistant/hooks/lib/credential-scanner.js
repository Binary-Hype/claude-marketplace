/**
 * Finds credentials in added lines.
 * Input: [{ file, text }]. Output: [{ type, file, line_preview }], values redacted.
 */

const TOKEN_PATTERNS = [
  [/AKIA[0-9A-Z]{16}/, 'AWS Access Key ID'],
  [/-----BEGIN\s+(?:[A-Z]+\s+)*PRIVATE\s+KEY(?:\s+BLOCK)?-----/, 'Private Key'],
  [/ghp_[A-Za-z0-9]{36}/, 'GitHub Personal Access Token'],
  [/github_pat_[A-Za-z0-9_]{60,}/, 'GitHub Fine-grained Token'],
  [/gho_[A-Za-z0-9]{36}/, 'GitHub OAuth Token'],
  [/ghu_[A-Za-z0-9]{36}/, 'GitHub User-to-Server Token'],
  [/ghs_[A-Za-z0-9]{36}/, 'GitHub Server-to-Server Token'],
  [/ghr_[A-Za-z0-9]{36}/, 'GitHub Refresh Token'],
  [/glpat-[A-Za-z0-9_-]{20,}/, 'GitLab Personal Access Token'],
  [/xoxb-[0-9]{10,}-[0-9]{10,}-[A-Za-z0-9]{24,}/, 'Slack Bot Token'],
  [/xoxp-[0-9]{10,}-[0-9]{10,}-[A-Za-z0-9]{24,}/, 'Slack User Token'],
  [/https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]+\/B[A-Z0-9]+\/[A-Za-z0-9]+/, 'Slack Webhook URL'],
  [/https:\/\/discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+/, 'Discord Webhook URL'],
  [/sk_live_[A-Za-z0-9]{24,}/, 'Stripe Live Secret Key'],
  [/rk_live_[A-Za-z0-9]{24,}/, 'Stripe Live Restricted Key'],
  [/SK[a-f0-9]{32}/, 'Twilio API Key'],
  [/SG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}/, 'SendGrid API Key'],
  [/AIza[A-Za-z0-9_-]{35}/, 'Google API Key'],
  [/eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, 'JWT Token'],
  [/(?:mysql|mariadb|postgres|postgresql|mongodb|redis|amqp):\/\/[^:\s]+:[^@\s]+@/i, 'Database connection string with credentials'],
];

const API_KEY_KEYS = '(?:api[_-]?key|api[_-]?secret|secret[_-]?key|access[_-]?key|auth[_-]?token|secret[_-]?token)';
const PASSWORD_KEYS = '(?:password|passwd|pwd)';
const SECRET_KEYS = '(?:secret|token|private[_-]?key|signing[_-]?key|encryption[_-]?key)';

// key = "value", key: "value", "key": "value", 'key' => 'value'
const quoted = (key, value) =>
  new RegExp(`${key}(?<keyQuote>['"]?)\\s*(?:=>|:=|[=:])\\s*(?<q>['"])(?<value>${value})\\k<q>`, 'i');
// key: value and KEY=value, in config files only
const bare = (key) => new RegExp(`^\\s*(?:export\\s+)?[\\w.-]*${key}\\s*[:=]\\s*(?<value>[^\\s'"#]{8,})\\s*(?:#.*)?$`, 'i');

const ASSIGNMENTS = [
  [quoted(API_KEY_KEYS, '[A-Za-z0-9/+=_.~-]{8,}'), 'API Key/Secret assignment'],
  [quoted(PASSWORD_KEYS, '(?:(?!\\k<q>).){8,}'), 'Password assignment'],
  [quoted(SECRET_KEYS, '[A-Za-z0-9/+=]{32,}'), 'High-entropy secret value'],
];
const CONFIG_ASSIGNMENTS = [
  [bare(API_KEY_KEYS), 'API Key/Secret assignment'],
  [bare(PASSWORD_KEYS), 'Password assignment'],
];
const CONFIG_FILE = /(?:\.(?:ya?ml|ini|conf|cfg|toml|properties|env)|(?:^|\/)\.env(?:\.[\w.-]+)?)$/i;

const SKIP_FILES = [
  /(?:^|\/)(?:tests?|specs?|__tests?__|__mocks?__|fixtures?)\//i,
  /\.test\./, /\.spec\./, /\.example$/, /\.sample$/, /\.dist$/, /\.md$/, /CHANGELOG/, /README/,
];

const PLACEHOLDERS = [
  'test', 'testing', 'example', 'changeme', 'password', 'secret',
  'xxx', 'yyy', 'zzz', 'dummy', 'fake', 'sample', 'placeholder',
  'your-api-key', 'your-secret', 'your-token', 'replace-me',
  'todo', 'fixme', 'change-me', 'insert-here',
];

const COMMENT_PREFIXES = ['#', '//', '/*', '*', '<!--', '%', '-- '];

// ${VAR}, $VAR, {{ var }}, %env(VAR)%, <placeholder>, !vault, env(...), process.env.X
const REFERENCE = /^(?:\$[\w{(]|\{\{|%[\w(]|<|!|&|\*|env\(|process\.env)/;
const VALIDATION_RULE = /^(?:required|nullable|sometimes|string|confirmed|min|max|bail|present|filled|current_password)\b/;

function isPlaceholder(value) {
  const v = value.toLowerCase();
  if (PLACEHOLDERS.some((p) => v.startsWith(p))) return true;
  return new Set(v.replace(/[-_]/g, '')).size <= 2;
}

/**
 * Array keys, JSON keys and bare config values also hold labels, translation
 * keys and validation rules, so those need to look like a secret.
 */
function looksLikeSecret(value) {
  return !/\s/.test(value) && !VALIDATION_RULE.test(value) && /[\d!@#$%^&*]/.test(value);
}

function redact(text) {
  return text.length <= 12
    ? `${text.slice(0, 3)}...${text.slice(-2)}`
    : `${text.slice(0, 6)}...${text.slice(-4)}`;
}

function scanLine(file, text) {
  for (const [pattern, type] of TOKEN_PATTERNS) {
    const m = pattern.exec(text);
    if (m) return { type, file, line_preview: redact(m[0]) };
  }
  const assignments = CONFIG_FILE.test(file) ? [...ASSIGNMENTS, ...CONFIG_ASSIGNMENTS] : ASSIGNMENTS;
  for (const [pattern, type] of assignments) {
    const m = pattern.exec(text);
    if (!m) continue;
    const { value, q, keyQuote } = m.groups;
    if (REFERENCE.test(value) || isPlaceholder(value)) continue;
    if ((keyQuote || !q) && !looksLikeSecret(value)) continue;
    return { type, file, line_preview: redact(m[0].trim()) };
  }
  return null;
}

function scan(lines) {
  return lines
    .filter(({ file, text }) =>
      !SKIP_FILES.some((p) => p.test(file)) && !COMMENT_PREFIXES.some((p) => text.trim().startsWith(p)))
    .map(({ file, text }) => scanLine(file, text))
    .filter(Boolean);
}

/** Added lines of a unified diff with a/ and b/ prefixes. */
function addedLines(diff) {
  const lines = [];
  let file = 'unknown';
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ b/')) file = line.slice(6).trim();
    else if (line.startsWith('+') && !line.startsWith('+++')) lines.push({ file, text: line.slice(1) });
  }
  return lines;
}

module.exports = { addedLines, scan };
