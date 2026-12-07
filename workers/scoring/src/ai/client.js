/**
 * One OpenAI-compatible chat client (DOC-2 section 5.5).
 *
 * No SDK: a plain `fetch`, a 30 s timeout, one retry and at most two requests in flight
 * across the process. The client is never constructed when no key is set.
 */

const DEFAULT_BASE_URL = 'https://api.openai.com/v1';
const DEFAULT_MODEL = 'gpt-4o-mini';
const DEFAULT_TIMEOUT_MS = 30000;
const DEFAULT_RETRIES = 1;
const MAX_CONCURRENCY = 2;

export function aiConfig() {
  return {
    baseUrl: (process.env.AI_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, ''),
    apiKey: process.env.AI_API_KEY ?? '',
    model: process.env.AI_MODEL || DEFAULT_MODEL,
  };
}

export function isAiConfigured() {
  return Boolean(aiConfig().apiKey.trim());
}

/* A tiny process-wide semaphore: two calls at a time, the rest wait their turn. */
let running = 0;
const waiting = [];

function acquire() {
  if (running < MAX_CONCURRENCY) {
    running += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => waiting.push(resolve));
}

function release() {
  const next = waiting.shift();
  if (next) next();
  else running -= 1;
}

async function withSlot(task) {
  await acquire();
  try {
    return await task();
  } finally {
    release();
  }
}

/**
 * @param {{ baseUrl?: string, apiKey?: string, model?: string, fetchImpl?: typeof fetch,
 *   timeoutMs?: number, retries?: number }} options
 */
export function createAiClient({
  baseUrl,
  apiKey,
  model,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  retries = DEFAULT_RETRIES,
} = {}) {
  const env = aiConfig();
  const resolved = {
    baseUrl: (baseUrl ?? env.baseUrl).replace(/\/+$/, ''),
    apiKey: apiKey ?? env.apiKey,
    model: model ?? env.model,
  };
  const configured = Boolean(String(resolved.apiKey).trim());

  async function once(messages) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(`${resolved.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${resolved.apiKey}`,
        },
        body: JSON.stringify({ model: resolved.model, messages, temperature: 0 }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const error = new Error(`AI request failed with ${response.status}`);
        error.status = response.status;
        throw error;
      }
      const payload = await response.json();
      const content = payload?.choices?.[0]?.message?.content;
      if (typeof content !== 'string' || !content.trim()) {
        throw new Error('The AI reply had no text');
      }
      return content;
    } finally {
      clearTimeout(timer);
    }
  }

  /** @param {Array<{ role: string, content: string }>} messages */
  async function complete(messages) {
    if (!configured) throw new Error('AI is not configured');
    return withSlot(async () => {
      let lastError;
      for (let attempt = 0; attempt <= retries; attempt += 1) {
        try {
          return await once(messages);
        } catch (error) {
          lastError = error;
        }
      }
      throw lastError;
    });
  }

  return { configured, baseUrl: resolved.baseUrl, model: resolved.model, complete };
}
