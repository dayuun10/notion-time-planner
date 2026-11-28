import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { bindPage, widgetUrlForPage } from '../lib/notion.mjs';
import { handleWebhook, validSignature } from '../lib/webhook.mjs';
const databaseId = '38473b0b36ef80239258c9eb6bd3115d';
const pageId = '42573b0b36ef8060bce9f65ee13fbb9b';
const blockId = '42573b0b36ef805399bcf1bf402e477e';
const widgetOrigin = 'https://notion-time-planner.vercel.app';
const secret = 'test-secret-not-real';
const env = { NOTION_API_TOKEN: 'test-token-not-real', NOTION_WEBHOOK_VERIFICATION_TOKEN: secret };
const event = { type: 'page.created', entity: { type: 'page', id: pageId } };
function signed(payload = event, signatureSecret = secret) {
  const body = JSON.stringify(payload); const signature = 'sha256=' + createHmac('sha256', signatureSecret).update(body).digest('hex');
  return new Request(widgetOrigin + '/api/notion-webhook', { method: 'POST', headers: { 'x-notion-signature': signature }, body });
}
test('자기 위젯 주소만 페이지 전용 주소로 변경', () => {
  assert.equal(widgetUrlForPage(widgetOrigin + '/', pageId, widgetOrigin), widgetOrigin + '/?page=' + pageId);
  assert.equal(widgetUrlForPage(widgetOrigin + '/?page=old&day=2026-11-27', pageId, widgetOrigin), widgetOrigin + '/?page=' + pageId);
  assert.equal(widgetUrlForPage(widgetOrigin + '/?page=' + pageId, pageId, widgetOrigin), null);
  assert.equal(widgetUrlForPage('https://example.com/', pageId, widgetOrigin), null);
  assert.equal(widgetUrlForPage(widgetOrigin + '/unrelated', pageId, widgetOrigin), null);
  assert.equal(widgetUrlForPage('javascript:alert(1)', pageId, widgetOrigin), null);
});
test('허용한 데이터베이스 안의 위젯만 수정, 재시도는 추가 수정 없음', async () => {
  const changes = []; let current = widgetOrigin + '/';
  const request = async (path, method = 'GET', body) => {
    if (path.startsWith('pages/')) return { parent: { type: 'database_id', database_id: databaseId } };
    if (method === 'PATCH') { changes.push(body); current = body.embed.url; return {}; }
    return { results: [{ id: blockId, type: 'embed', embed: { url: current } }], has_more: false };
  };
  assert.equal((await bindPage(pageId, { databaseId, widgetOrigin, request })).updated, 1);
  assert.deepEqual(changes[0], { embed: { url: widgetOrigin + '/?page=' + pageId } });
  assert.equal((await bindPage(pageId, { databaseId, widgetOrigin, request })).updated, 0); assert.equal(changes.length, 1);
});
test('다른 데이터베이스와 하위 일반 페이지는 수정하지 않음', async () => {
  for (const parent of [{ type: 'database_id', database_id: blockId }, { type: 'page_id', page_id: databaseId }]) {
    let calls = 0; const request = async () => { calls++; return { parent }; };
    assert.equal((await bindPage(pageId, { databaseId, widgetOrigin, request })).reason, 'outside_database'); assert.equal(calls, 1);
  }
});
test('새 API의 data_source 부모 데이터베이스 검증', async () => {
  const paths = []; const request = async path => {
    paths.push(path);
    if (path.startsWith('pages/')) return { parent: { type: 'data_source_id', data_source_id: blockId } };
    if (path.startsWith('data_sources/')) return { parent: { database_id: databaseId } };
    return { results: [], has_more: false };
  };
  await bindPage(pageId, { databaseId, widgetOrigin, request }); assert.ok(paths.some(p => p.startsWith('blocks/')));
});
test('열 내부 탐색·페이지네이션 지원, 동기화 블록과 다른 페이지 제외', async () => {
  const paths = []; const request = async (path, method) => {
    paths.push(path);
    if (path.startsWith('pages/')) return { parent: { database_id: databaseId } };
    if (method === 'PATCH') return {};
    if (path.startsWith('blocks/' + pageId)) {
      if (path.includes('start_cursor')) return { results: [], has_more: false };
      return { results: [
        { id: blockId, type: 'column', has_children: true },
        { id: databaseId, type: 'synced_block', has_children: true },
        { id: databaseId, type: 'child_page', has_children: true }
      ], has_more: true, next_cursor: 'next' };
    }
    return { results: [{ id: blockId, type: 'embed', embed: { url: widgetOrigin + '/' } }], has_more: false };
  };
  const result = await bindPage(pageId, { databaseId, widgetOrigin, request });
  assert.equal(result.updated, 1); assert.ok(paths.some(p => p.includes('start_cursor=next'))); assert.ok(!paths.some(p => p.startsWith('blocks/' + databaseId)));
});
test('서명이 없거나 변조된 요청은 Notion API를 호출하지 않음', async () => {
  let calls = 0; const fetcher = async () => { calls++; throw new Error(); };
  assert.equal((await handleWebhook(signed(event, 'wrong'), { env, fetcher })).status, 401);
  const body = JSON.stringify(event); assert.equal(validSignature(body, 'sha256=00', secret), false);
  assert.equal(calls, 0);
});
test('서명된 이벤트가 실제 API 읽기와 embed PATCH를 수행', async () => {
  const patches = []; const fetcher = async (url, options) => {
    if (url.includes('/pages/')) return Response.json({ parent: { database_id: databaseId } });
    if (options.method === 'PATCH') { patches.push(JSON.parse(options.body)); return Response.json({}); }
    return Response.json({ results: [{ id: blockId, type: 'embed', embed: { url: widgetOrigin + '/' } }], has_more: false });
  };
  const response = await handleWebhook(signed(), { env, fetcher }); assert.equal(response.status, 200); assert.equal(patches.length, 1);
});
test('Notion 서버 오류에는 재시도 응답, 인증정보 출력 안 함', async () => {
  const logs = []; const response = await handleWebhook(signed(), { env, fetcher: async () => new Response('', { status: 429 }), log: s => logs.push(s) });
  assert.equal(response.status, 503); assert.ok(!logs.join().includes(env.NOTION_API_TOKEN));
});
test('별도 설정 플래그 없이 초기 검증 토큰 수신, 검증 후에는 서명 필수', async () => {
  const payload = { verification_token: 'secret_fakeverification123' }; const logs = [];
  const req = () => new Request(widgetOrigin, { method: 'POST', body: JSON.stringify(payload) });
  assert.equal((await handleWebhook(req(), { env: {}, log: s => logs.push(s) })).status, 503);
  const response = await handleWebhook(req(), { env: { NOTION_API_TOKEN: env.NOTION_API_TOKEN }, log: s => logs.push(s) });
  assert.equal(response.status, 200); assert.ok(!(await response.text()).includes(payload.verification_token)); assert.equal(logs.length, 1);
  assert.equal((await handleWebhook(req(), { env, log: s => logs.push(s) })).status, 401); assert.equal(logs.length, 1);
});
test('기존 URL·DB 환경 변수가 남아 있어도 고정 설정만 사용', async () => {
  const patches = []; const fetcher = async (url, options) => {
    if (url.includes('/pages/')) return Response.json({ parent: { database_id: databaseId } });
    if (options.method === 'PATCH') { patches.push(JSON.parse(options.body)); return Response.json({}); }
    return Response.json({ results: [{ id: blockId, type: 'embed', embed: { url: widgetOrigin + '/' } }], has_more: false });
  };
  const staleEnv = { ...env, WIDGET_ORIGIN: 'https://unused.invalid', NOTION_DATABASE_ID: 'unused', NOTION_WEBHOOK_SETUP: 'false' };
  const response = await handleWebhook(signed(), { env: staleEnv, fetcher });
  assert.equal(response.status, 200); assert.deepEqual(patches, [{ embed: { url: widgetOrigin + '/?page=' + pageId } }]);
});
test('초기 설정에서 서명 없는 일반 이벤트는 처리하지 않음', async () => {
  let calls = 0; const fetcher = async () => { calls++; throw new Error('Must not call Notion'); };
  const request = new Request(widgetOrigin, { method: 'POST', body: JSON.stringify(event) });
  assert.equal((await handleWebhook(request, { env: { NOTION_API_TOKEN: env.NOTION_API_TOKEN }, fetcher })).status, 503);
  assert.equal(calls, 0);
});
test('템플릿 내용이 아직 없을 때 수정 없이 종료, content_updated 이벤트로 재처리', async () => {
  let ready = false; let patches = 0;
  const fetcher = async (url, options) => {
    if (url.includes('/pages/')) return Response.json({ parent: { database_id: databaseId } });
    if (options.method === 'PATCH') { patches++; return Response.json({}); }
    return Response.json({ results: ready ? [{ id: blockId, type: 'embed', embed: { url: widgetOrigin } }] : [], has_more: false });
  };
  await handleWebhook(signed(), { env, fetcher }); assert.equal(patches, 0); ready = true;
  await handleWebhook(signed({ ...event, type: 'page.content_updated' }), { env, fetcher }); assert.equal(patches, 1);
});
test('GET·잘못된 JSON·과도한 요청 거부', async () => {
  assert.equal((await handleWebhook(new Request(widgetOrigin), { env })).status, 405);
  assert.equal((await handleWebhook(new Request(widgetOrigin, { method: 'POST', body: '{' }), { env })).status, 400);
  assert.equal((await handleWebhook(new Request(widgetOrigin, { method: 'POST', body: 'x'.repeat(262145) }), { env })).status, 413);
});
