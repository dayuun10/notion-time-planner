import { compactId, createNotionClient } from '../lib/notion.mjs';
const DATABASE_ID = '38473b0b36ef80239258c9eb6bd3115d';
const json = (value, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
export async function handlePlannerDate(request, { env = process.env, fetcher = fetch } = {}) {
  if (request.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET' } });
  let pageId;
  try { pageId = compactId(new URL(request.url).searchParams.get('page')); }
  catch { return json({ error: 'Invalid page ID' }, 400); }
  if (!env.NOTION_API_TOKEN) return json({ error: 'Server configuration required' }, 503);
  try {
    const notion = createNotionClient(env.NOTION_API_TOKEN, fetcher);
    const page = await notion('pages/' + pageId);
    if (page.in_trash || page.archived) return json({ error: 'Page unavailable' }, 404);
    let databaseId = page.parent?.database_id;
    if (page.parent?.type === 'data_source_id' && !databaseId) {
      const source = await notion('data_sources/' + compactId(page.parent.data_source_id));
      databaseId = source.parent?.database_id;
    }
    if (!databaseId || compactId(databaseId) !== DATABASE_ID) return json({ error: 'Page unavailable' }, 404);
    const property = page.properties?.['날짜'];
    const date = property?.type === 'date' ? property.date?.start?.slice(0, 10) : null;
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) return json({ date });
    if (!page.created_time || !Number.isFinite(Date.parse(page.created_time))) throw new Error('Missing date');
    // Only schedule metadata is returned; page content and credentials stay on the server.
    return json({ createdTime: page.created_time });
  } catch (error) {
    return json({ error: 'Date unavailable' }, error.status === 404 ? 404 : 503);
  }
}
export default { fetch: request => handlePlannerDate(request) };
