import pino from 'pino';

/** Structured logs with ids and counts only; no page bodies and no secrets. */
export const logger = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  base: { tool: 'scraper' },
});
