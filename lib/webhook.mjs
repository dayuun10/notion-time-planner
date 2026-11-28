import { createHmac, timingSafeEqual } from 'node:crypto';
import { bindPage, compactId, createNotionClient } from './notion.mjs';
export function validSignature(raw, signature, secret) {
  if (!secret || typeof signature !== 'string' || !/^sha256=[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = createHmac('sha256', secret).update(raw).digest();
  return timingSafeEqual(expected, Buffer.from(signature.slice(7), 'hex'));
}
const json = (value, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
export async function handleWebhook(request, { env = process.env, fetcher = fetch, log = console.info } = {}) {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: { Allow: 'POST' } });
  // Read the exact bytes before JSON parsing so signature checks are trustworthy.
  const chunks = []; let size = 0;
  if (request.body) {
    const reader = request.body.getReader();
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > 262144) { await reader.cancel(); return json({ error: 'Payload too large' }, 413); }
      chunks.push(value);
    }
  }
  const raw = Buffer.concat(chunks);
  let event;
  try { event = JSON.parse(raw.toString('utf8')); } catch { return json({ error: 'Invalid JSON' }, 400); }
  if (!event || typeof event !== 'object') return json({ error: 'Invalid event' }, 400);
  if (!env.NOTION_WEBHOOK_VERIFICATION_TOKEN) {
    if (env.NOTION_WEBHOOK_SETUP === 'true' && typeof event.verification_token === 'string' && /^secret_[a-zA-Z0-9_-]{10,200}$/.test(event.verification_token)) {
      // Only during explicit setup. The owner copies this from private Vercel
      // logs into Notion and the environment; it is never sent to the browser.
      log('Notion webhook verification token (setup only): ' + event.verification_token);
      return json({ received: true });
    }
    return json({ error: 'Webhook setup required' }, 503);
  }
  if (!validSignature(raw, request.headers.get('x-notion-signature'), env.NOTION_WEBHOOK_VERIFICATION_TOKEN)) return json({ error: 'Invalid signature' }, 401);
  if (!['page.created', 'page.content_updated'].includes(event.type) || event.entity?.type !== 'page') return json({ ignored: true });
  let pageId;
  try { pageId = compactId(event.entity.id); } catch { return json({ error: 'Invalid page ID' }, 400); }
  if (!env.NOTION_API_TOKEN || !env.NOTION_DATABASE_ID || !env.WIDGET_ORIGIN) return json({ error: 'Server configuration required' }, 503);
  try {
    compactId(env.NOTION_DATABASE_ID);
    const origin = new URL(env.WIDGET_ORIGIN);
    if (origin.protocol !== 'https:') throw new Error('HTTPS required');
    const result = await bindPage(pageId, { databaseId: env.NOTION_DATABASE_ID, widgetOrigin: origin.origin, request: createNotionClient(env.NOTION_API_TOKEN, fetcher) });
    return json(result);
  } catch (error) {
    // A 5xx asks Notion to retry. An idempotent URL update tolerates duplicates.
    log('Notion binding failed; retry required. HTTP status: ' + (error.status ?? 'internal'));
    return json({ error: 'Binding failed; retry required' }, 503);
  }
}
