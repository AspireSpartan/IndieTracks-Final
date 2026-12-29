// What counts as a secret. Used by the Git hooks, `npm run check:secrets` and CI.

const ALLOWED_FILES = new Set([".env.example", ".env.cloud.example"]);

const BLOCKED_FILES = [
  [/^\.env(\..*)?$/i, "environment file"],
  [/\.(pem|key|p12|pfx|crt|cer|der|jks|keystore|ppk|gpg|kdbx)$/i, "key or certificate"],
  [/^id_(rsa|dsa|ecdsa|ed25519)/i, "SSH key"],
  [/service[-_]?account.*\.json$/i, "service account credentials"],
  [/firebase-adminsdk.*\.json$/i, "Firebase admin credentials"],
  [/^(credentials|client_secret.*)\.json$/i, "credentials file"],
  [/^\.(pgpass|netrc|npmrc)$/i, "credentials file"],
  [/\.(dump|bak|sqlite3?)$/i, "database dump"],
  [/\.log$/i, "log file"],
];

const CONTENT_RULES = [
  [/-----BEGIN (?:[A-Z]+ )*PRIVATE KEY/, "private key"],
  [/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/, "AWS access key"],
  [/\bAIza[\w-]{35}/, "Google or Firebase API key"],
  [/\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_\w{60,})/, "GitHub token"],
  [/\bxox[abeoprs]-[A-Za-z0-9-]{10,}/, "Slack token"],
  [/\b(?:sk|rk)_live_[A-Za-z0-9]{16,}/, "Stripe live key"],
  [/\bwhsec_[A-Za-z0-9+/=]{24,}/, "webhook secret"],
  [/\bsb_secret_[\w-]{16,}/, "Supabase secret key"],
  [/\bsbp_[a-f0-9]{40}/, "Supabase access token"],
  [/\bsk-(?:ant-|proj-)?[\w-]{32,}/, "AI provider key"],
  [/\bnpm_[A-Za-z0-9]{36}/, "npm token"],
  [/\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/, "signed token (JWT)"],
];

const DB_URL = /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|sqlserver):\/\/[^:\s/"']+:([^@\s"']+)@([^:/\s"'?]+)/gi;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "db", "postgres"]);
const ASSIGNMENT = /(?:secret|passwd|password|api_?key|access_?key|private_?key|token)\w*["']?\s*[:=]\s*(["'`])([^"'`\s]{12,})\1/gi;
// Unquoted KEY=value, as written in env files.
const ENV_LINE = /^[ \t]*(?:export[ \t]+)?[A-Z0-9_]*(?:SECRET|PASSWORD|API_?KEY|ACCESS_?KEY|PRIVATE_?KEY|TOKEN)[A-Z0-9_]*=([^\s"'`#]{12,})/gm;

const isPlaceholder = (value) =>
  /^[A-Z_<>[\]-]+$/.test(value) || /\$\{|\$\(|process\.env|example|placeholder|change-?me|your[-_]/i.test(value);

/** Returns the reason a path may not be committed, or null. */
export function checkPath(path) {
  const name = path.split("/").pop();
  if (ALLOWED_FILES.has(name)) return null;
  return BLOCKED_FILES.find(([rule]) => rule.test(name))?.[1] ?? null;
}

/** Returns { line, reason } for each secret found. The secret itself is never returned. */
export function checkContent(content, path = "") {
  // Dropping NULs also makes UTF-16 files (Windows PowerShell's default) readable.
  const text = content.replaceAll("\0", "");
  const hits = [];
  const add = (index, reason) => hits.push({ line: text.slice(0, index).split("\n").length, reason });

  for (const [rule, reason] of CONTENT_RULES) {
    const match = rule.exec(text);
    if (match) add(match.index, reason);
  }
  for (const match of text.matchAll(DB_URL)) {
    if (!LOCAL_HOSTS.has(match[2].toLowerCase()) && !isPlaceholder(match[1])) {
      add(match.index, "database URL with a password");
    }
  }
  if (!path.endsWith("package-lock.json")) {
    for (const match of text.matchAll(ASSIGNMENT)) {
      if (!isPlaceholder(match[2])) add(match.index, "hard-coded secret or password");
    }
    for (const match of text.matchAll(ENV_LINE)) {
      if (!isPlaceholder(match[1])) add(match.index, "hard-coded secret or password");
    }
  }
  return hits;
}
