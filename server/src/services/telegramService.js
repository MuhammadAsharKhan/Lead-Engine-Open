/**
 * Telegram Bot API, one message at a time. Never throws: a failed alert must not break the
 * digest schedule or a webhook. Empty token or chat id means "off" (DOC-3 section 7).
 */

export function telegramConfig() {
  return {
    token: process.env.TELEGRAM_BOT_TOKEN ?? '',
    chatId: process.env.TELEGRAM_CHAT_ID ?? '',
  };
}

export function telegramEnabled() {
  const { token, chatId } = telegramConfig();
  return Boolean(token.trim() && chatId.trim());
}

/**
 * @returns {Promise<{ sent: boolean, reason?: string }>}
 */
export async function sendTelegram(text, { fetchImpl = globalThis.fetch } = {}) {
  const { token, chatId } = telegramConfig();
  if (!token.trim() || !chatId.trim()) return { sent: false, reason: 'disabled' };

  try {
    const response = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        disable_web_page_preview: true,
      }),
    });
    if (!response.ok) return { sent: false, reason: `telegram responded ${response.status}` };
    return { sent: true };
  } catch (error) {
    return { sent: false, reason: error.message };
  }
}
