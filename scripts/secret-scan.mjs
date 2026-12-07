#!/usr/bin/env node
/**
 * Scans the tracked tree and the whole git history for credential shapes.
 *
 * It prints the file (or commit), the pattern name and a masked line, never the value
 * itself. Exit 1 means something must be removed and, if real, rotated.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const PATTERNS = [
  { name: 'MongoDB URI with a password', re: /mongodb(?:\+srv)?:\/\/[^\s'"`@/]+:[^\s'"`@/]+@/g },
  { name: 'AWS access key', re: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: 'Private key block', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
  { name: 'sk-style API key', re: /\bsk-[A-Za-z0-9_-]{20,}/g },
  { name: 'Telegram bot token', re: /\b\d{8,10}:AA[\w-]{30,}/g },
  { name: 'GitHub token', re: /\bgh[pousr]_[A-Za-z0-9]{30,}/g },
  { name: 'Slack token', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}/g },
];

/** A secret assigned in source: long, and not an obvious placeholder or test value. */
const ASSIGNMENT = /(?:FIREBASE_SERVICE_ACCOUNT|AI_API_KEY|APIFY_TOKEN|CALCOM_WEBHOOK_SECRET|TELEGRAM_BOT_TOKEN)\s*[:=]\s*['"]?([^\s'"]{12,})/g;
const PLACEHOLDER = /(test|example|change|your|placeholder|secret-here|xxx|<|\$)/i;

/** Scans line by line so an empty value can never swallow the next line. */
function findingsIn(text, label, { assignments = true, lines = false } = {}) {
  const found = [];
  for (const [index, line] of text.split('\n').entries()) {
    const where = lines ? `${label}:${index + 1}` : label;
    for (const { name, re } of PATTERNS) {
      re.lastIndex = 0;
      const match = re.exec(line);
      if (match) found.push({ label: where, name, sample: match[0].slice(0, 8) + '…' });
    }
    if (!assignments) continue;
    ASSIGNMENT.lastIndex = 0;
    const match = ASSIGNMENT.exec(line);
    const computed = /crypto\.randomBytes|bcrypt\.hashSync|process\.env/.test(line);
    if (match && !computed && !PLACEHOLDER.test(match[1])) {
      found.push({ label: where, name: 'secret-looking environment value', sample: match[0].slice(0, 24) + '…' });
    }
  }
  return found;
}

const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
  .split('\0')
  .filter(Boolean);

let scanned = 0;
const findings = [];

for (const file of files) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    continue; // binary or unreadable
  }
  scanned += 1;
  findings.push(...findingsIn(text, file, { lines: true }));
}

const history = execFileSync('git', ['log', '--all', '--format=commit %H', '-p', '--no-color'], {
  encoding: 'utf8',
  maxBuffer: 512 * 1024 * 1024,
});
const historyLines = history.split('\n').length;
// History is checked for high-confidence token shapes only: test env values in old diffs are noise.
findings.push(...findingsIn(history, 'git history', { assignments: false }));

console.log(`Scanned ${scanned} tracked files and ${historyLines} history lines.`);
if (!findings.length) {
  console.log('No credential shapes found.');
  process.exit(0);
}

for (const finding of findings) {
  console.log(`FOUND ${finding.name} in ${finding.label}: ${finding.sample}`);
}
console.log(`${findings.length} finding(s). Remove them from the tree and, if they were real, rotate them.`);
process.exit(1);
