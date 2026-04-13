const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN ?? '';
const GROUP_CHAT_ID = process.env.TELEGRAM_GROUP_CHAT_ID ?? '';
const GROUP_THREAD_ID = process.env.TELEGRAM_GROUP_THREAD_ID ?? '';
const DM_CHAT_ID = process.env.TELEGRAM_CHAT_ID ?? '';

interface Destination {
  chatId: string;
  threadId?: number;
  label: string;
}

function getDestinations(): Destination[] {
  const dests: Destination[] = [];

  if (GROUP_CHAT_ID) {
    dests.push({
      chatId: GROUP_CHAT_ID,
      threadId: GROUP_THREAD_ID ? Number(GROUP_THREAD_ID) : undefined,
      label: 'group',
    });
  }

  // Fallback to DM if no group configured
  if (dests.length === 0 && DM_CHAT_ID) {
    dests.push({ chatId: DM_CHAT_ID, label: 'dm' });
  }

  return dests;
}

/** Send a message to all configured Telegram destinations.
 *  Pass threadId to override the default thread (e.g. ideas pipeline → separate topic). */
export async function sendTelegram(text: string, threadId?: number): Promise<boolean> {
  if (!BOT_TOKEN) {
    console.warn('[Telegram] BOT_TOKEN not set — skipping');
    console.log('\n--- DIGEST PREVIEW ---\n');
    console.log(text.replace(/<[^>]+>/g, ''));
    console.log('\n--- END PREVIEW ---\n');
    return false;
  }

  const destinations = getDestinations();
  if (destinations.length === 0) {
    console.warn('[Telegram] No CHAT_ID or GROUP_CHAT_ID set — skipping');
    return false;
  }

  const chunks = splitMessage(text, 4000);
  let allOk = true;

  for (const dest of destinations) {
    for (const chunk of chunks) {
      try {
        const body: Record<string, unknown> = {
          chat_id: dest.chatId,
          text: chunk,
          parse_mode: 'HTML',
          disable_web_page_preview: true,
        };
        const effectiveThreadId = threadId ?? dest.threadId;
        if (effectiveThreadId) {
          body.message_thread_id = effectiveThreadId;
        }

        const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });

        if (!res.ok) {
          const err = await res.text();
          console.error(`[Telegram] Send to ${dest.label} failed: ${res.status} ${err}`);
          allOk = false;
        }
      } catch (e) {
        console.error(
          `[Telegram] Error (${dest.label}): ${e instanceof Error ? e.message : String(e)}`,
        );
        allOk = false;
      }
    }
    console.log(`[Telegram] Sent to ${dest.label} (${chunks.length} msg)`);
  }

  return allOk;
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
