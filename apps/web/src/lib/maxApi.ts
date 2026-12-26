// MAX Bot API caller. The token stays on the server (MAX_BOT_TOKEN).
// Outbound HTTP is skipped when MAX_DISABLE_OUTBOUND=1 or the token is missing:
// returns { ok: true, skipped: true } and never throws.

export interface MaxApiResult {
  ok: boolean;
  skipped?: boolean;
  status?: number;
  description?: string;
}

const MAX_API = 'https://platform-api2.max.ru';

export function maxOutboundDisabled(): boolean {
  return process.env.MAX_DISABLE_OUTBOUND === '1' || !process.env.MAX_BOT_TOKEN?.trim();
}

async function maxRequest(
  path: string,
  init: { method: string; body?: unknown; query?: Record<string, string> },
): Promise<MaxApiResult> {
  if (maxOutboundDisabled()) return { ok: true, skipped: true };
  const token = process.env.MAX_BOT_TOKEN!.trim();
  const url = new URL(path, MAX_API);
  for (const [key, value] of Object.entries(init.query ?? {})) {
    url.searchParams.set(key, value);
  }
  try {
    const response = await fetch(url, {
      method: init.method,
      headers: {
        Authorization: token,
        'Content-Type': 'application/json',
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      return { ok: false, status: response.status, description: `max ${response.status}` };
    }
    return { ok: true, status: response.status };
  } catch (error) {
    console.error('[max] request failed', error);
    return { ok: false, description: 'max request failed' };
  }
}

/** Send a text message to a MAX user or chat. */
export async function sendMaxMessage(args: {
  chatId?: string | number;
  userId?: string | number;
  text: string;
  attachments?: unknown;
}): Promise<MaxApiResult> {
  const query: Record<string, string> = {};
  if (args.userId !== undefined) query.user_id = String(args.userId);
  else if (args.chatId !== undefined) query.chat_id = String(args.chatId);
  return maxRequest('/messages', {
    method: 'POST',
    query,
    body: {
      text: args.text,
      ...(args.attachments ? { attachments: args.attachments } : {}),
    },
  });
}

export async function notifyMaxCustomer(chatId: string | number, text: string) {
  return sendMaxMessage({ chatId, text });
}

export async function notifyMaxProvider(chatId: string | number, text: string) {
  return sendMaxMessage({ chatId, text });
}

export async function notifyMaxDispatcher(chatId: string | number, text: string) {
  return sendMaxMessage({ chatId, text });
}
