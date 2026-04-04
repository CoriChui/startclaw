const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN ?? '';
const CHAT_ID = process.env.TELEGRAM_CHAT_ID ?? '';

/** Send a message via Telegram Bot API (HTML parse mode). */
export async function sendTelegram(text: string): Promise<boolean> {
  if (!BOT_TOKEN || !CHAT_ID) {
    console.warn('[Telegram] BOT_TOKEN or CHAT_ID not set — skipping');
    console.log('\n--- DIGEST PREVIEW ---\n');
    console.log(text.replace(/<[^>]+>/g, ''));
    console.log('\n--- END PREVIEW ---\n');
    return false;
  }

  // Telegram has 4096 char limit — split if needed
  const chunks = splitMessage(text, 4000);

  for (const chunk of chunks) {
    try {
      const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: CHAT_ID,
          text: chunk,
          parse_mode: 'HTML',
          disable_web_page_preview: true,
        }),
      });

      if (!res.ok) {
        const err = await res.text();
        console.error(`[Telegram] Send failed: ${res.status} ${err}`);
        return false;
      }
    } catch (e) {
      console.error(`[Telegram] Error: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  }

  console.log(`[Telegram] Digest sent (${chunks.length} message(s))`);
  return true;
}

function splitMessage(text: string, maxLen: number): string[] {
  if (text.length <= maxLen) return [text];

  const chunks: string[] = [];
  const lines = text.split('\n');
  let current = '';

  for (const line of lines) {
    if (current.length + line.length + 1 > maxLen) {
      chunks.push(current);
      current = line;
    } else {
      current += (current ? '\n' : '') + line;
    }
  }
  if (current) chunks.push(current);

  return chunks;
}
