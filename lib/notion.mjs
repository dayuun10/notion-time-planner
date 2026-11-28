const ID = /^(?:[0-9a-f]{32}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;
export function compactId(value) {
  if (typeof value !== 'string' || !ID.test(value)) throw new Error('Invalid Notion ID');
  return value.replaceAll('-', '').toLowerCase();
}
export function widgetUrlForPage(raw, pageId, widgetOrigin) {
  let url;
  try { url = new URL(raw); } catch { return null; }
  if (url.origin !== new URL(widgetOrigin).origin || !['/', '/index.html', '/time-planner.html'].includes(url.pathname)) return null;
  url.searchParams.delete('day');
  url.searchParams.set('page', compactId(pageId));
  return url.href === raw ? null : url.href;
}
export function createNotionClient(token, fetcher = fetch) {
  return async function request(path, method = 'GET', body) {
    const response = await fetcher('https://api.notion.com/v1/' + path, {
      method,
      headers: { Authorization: 'Bearer ' + token, 'Notion-Version': '2025-09-03', 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) {
      const error = new Error('Notion request failed');
      error.status = response.status;
      throw error; // Do not expose page content, tokens, or raw API responses.
    }
    return response.json();
  };
}
export async function bindPage(pageId, { databaseId, widgetOrigin, request }) {
  compactId(pageId); const expectedDatabase = compactId(databaseId);
  const page = await request('pages/' + pageId);
  if (page.in_trash || page.archived) return { updated: 0, reason: 'archived' };
  let parentDatabase = page.parent?.database_id;
  if (page.parent?.type === 'data_source_id' && !parentDatabase) {
    const dataSource = await request('data_sources/' + compactId(page.parent.data_source_id));
    parentDatabase = dataSource.parent?.database_id;
  }
  if (!parentDatabase || compactId(parentDatabase) !== expectedDatabase) return { updated: 0, reason: 'outside_database' };
  let updated = 0, requests = 0;
  async function visit(blockId, depth = 0) {
    if (depth > 8) throw new Error('Page nesting limit exceeded');
    let cursor = null;
    do {
      if (++requests > 60) throw new Error('Page scan limit exceeded');
      const query = cursor ? '&start_cursor=' + encodeURIComponent(cursor) : '';
      const batch = await request('blocks/' + blockId + '/children?page_size=100' + query);
      if (!Array.isArray(batch.results)) throw new Error('Invalid Notion block response');
      for (const block of batch.results) {
        if (block.in_trash || block.archived) continue;
        if (block.type === 'embed') {
          const target = widgetUrlForPage(block.embed?.url, pageId, widgetOrigin);
          if (target) { await request('blocks/' + compactId(block.id), 'PATCH', { embed: { url: target } }); updated++; }
        }
        // Synced blocks are shared across pages; touching them would mix plans.
        if (block.has_children && !['child_page', 'child_database', 'synced_block'].includes(block.type)) await visit(compactId(block.id), depth + 1);
      }
      cursor = batch.has_more ? batch.next_cursor : null;
      if (batch.has_more && !cursor) throw new Error('Missing Notion cursor');
    } while (cursor);
  }
  await visit(pageId);
  return { updated, reason: updated ? 'bound' : 'unchanged_or_template_pending' };
}
