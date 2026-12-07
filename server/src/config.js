/**
 * Environment access. Values are read at call time so tests can set them before importing.
 */
export function config() {
  return {
    nodeEnv: process.env.NODE_ENV ?? 'development',
    port: Number(process.env.PORT ?? 4000),
    mongodbUri: process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/lead_engine',
    dashboardOrigin: process.env.DASHBOARD_ORIGIN ?? 'http://localhost:5173',
    firebaseProjectId: process.env.FIREBASE_PROJECT_ID ?? '',
    firebaseServiceAccount: process.env.FIREBASE_SERVICE_ACCOUNT ?? '',
    firebaseServiceAccountPath: process.env.FIREBASE_SERVICE_ACCOUNT_PATH ?? '',
    authAllowedDomains: (process.env.AUTH_ALLOWED_DOMAINS ?? '')
      .split(',')
      .map((domain) => domain.trim().toLowerCase().replace(/^@/, ''))
      .filter(Boolean),
    telegramBotToken: process.env.TELEGRAM_BOT_TOKEN ?? '',
    telegramChatId: process.env.TELEGRAM_CHAT_ID ?? '',
    calcomWebhookSecret: process.env.CALCOM_WEBHOOK_SECRET ?? '',
    backupDir: process.env.BACKUP_DIR || './backups',
  };
}

/** Throws when the server cannot verify Firebase tokens at all. */
export function requireSecrets() {
  const env = config();
  const hasFirebase =
    Boolean(env.firebaseProjectId) ||
    Boolean(env.firebaseServiceAccount) ||
    Boolean(env.firebaseServiceAccountPath);
  if (!hasFirebase) {
    throw new Error(
      'Missing required environment values: FIREBASE_PROJECT_ID (or FIREBASE_SERVICE_ACCOUNT / FIREBASE_SERVICE_ACCOUNT_PATH). See .env.example.',
    );
  }
}
