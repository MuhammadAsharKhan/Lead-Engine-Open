import { afterEach, describe, expect, it } from 'vitest';
import { digestText, localClock, runDigest } from '../src/services/digestService.js';
import { sendTelegram, telegramEnabled } from '../src/services/telegramService.js';

const settings = (overrides = {}) => ({
  defaultTz: 'Asia/Dubai',
  digest: { enabled: true, time: '08:00' },
  ...overrides,
});

const COUNTS = { toMessageTotal: 30, followUpsDue: 12, demosToday: 2 };

/** 08:00 in Dubai (UTC+4) is 04:00 UTC. */
const MORNING = new Date('2026-03-02T04:00:00Z');

afterEach(() => {
  delete process.env.TELEGRAM_BOT_TOKEN;
  delete process.env.TELEGRAM_CHAT_ID;
});

describe('digest', () => {
  it('formats the message the document asks for', () => {
    expect(digestText({ toMessage: 30, followUps: 12, demos: 2 })).toBe(
      'Today: 30 to message, 12 follow-ups, 2 demos',
    );
  });

  it('reads the clock in the configured time zone', () => {
    expect(localClock(MORNING, 'Asia/Dubai')).toBe('08:00');
    expect(localClock(MORNING, 'UTC')).toBe('04:00');
  });

  it('sends once at the configured local minute', async () => {
    const sent = [];
    const result = await runDigest({
      now: MORNING,
      settings: settings(),
      counts: COUNTS,
      send: async (text) => {
        sent.push(text);
        return { sent: true };
      },
    });

    expect(result.sent).toBe(true);
    expect(sent).toEqual(['Today: 30 to message, 12 follow-ups, 2 demos']);
  });

  it('does nothing when the digest is off or the minute is wrong', async () => {
    const send = async () => {
      throw new Error('should not send');
    };

    expect((await runDigest({ now: MORNING, settings: settings({ digest: { enabled: false, time: '08:00' } }), counts: COUNTS, send })).reason).toBe('disabled');
    expect((await runDigest({ now: MORNING, settings: settings({ digest: { enabled: true, time: '09:00' } }), counts: COUNTS, send })).reason).toBe('not the digest minute');
  });

  it('stays off when the Telegram token is empty', async () => {
    expect(telegramEnabled()).toBe(false);
    expect(await sendTelegram('hello')).toEqual({ sent: false, reason: 'disabled' });
  });

  it('posts to the Bot API when a token and chat id are set', async () => {
    process.env.TELEGRAM_BOT_TOKEN = 'test-token';
    process.env.TELEGRAM_CHAT_ID = '12345';
    const calls = [];

    const result = await sendTelegram('hello', {
      fetchImpl: async (url, options) => {
        calls.push({ url, body: JSON.parse(options.body) });
        return { ok: true, status: 200 };
      },
    });

    expect(result.sent).toBe(true);
    expect(calls[0].url).toContain('/bottest-token/sendMessage');
    expect(calls[0].body).toMatchObject({ chat_id: '12345', text: 'hello' });
  });

  it('never throws when Telegram is unreachable', async () => {
    process.env.TELEGRAM_BOT_TOKEN = 'test-token';
    process.env.TELEGRAM_CHAT_ID = '12345';
    const result = await sendTelegram('hello', {
      fetchImpl: async () => {
        throw new Error('network down');
      },
    });
    expect(result).toEqual({ sent: false, reason: 'network down' });
  });
});
