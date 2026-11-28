import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlannerStore, freshState, STORAGE_KEY, SHARED_KEY, PLAN_PREFIX, normalizePageId } from '../dist/model.mjs';
const yesterday = '42573b0b36ef8060bce9f65ee13fbb9b';
const today = '42573b0b36ef805399bcf1bf402e477e';
const memory = () => {
  const data = new Map();
  return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), data };
};
test('빈 새 페이지와 어제 기록이 독립적으로 저장됨', () => {
  const storage = memory(); const old = createPlannerStore(storage, yesterday); let a = old.load();
  a.cells[15] = 'red'; a.cells[16] = 'red'; old.save(a);
  const next = createPlannerStore(storage, today); const b = next.load(); assert.ok(b.cells.every(c => c === null));
  b.cells[48] = 'blue'; next.save(b);
  assert.equal(old.load().cells[15], 'red'); assert.equal(old.load().cells[48], null);
  assert.equal(next.load().cells[48], 'blue'); assert.equal(next.load().cells[15], null);
});
test('수학 색상과 이름은 새 페이지에도 유지됨', () => {
  const storage = memory(); const store = createPlannerStore(storage, yesterday); const a = store.load();
  a.colors[0] = { id: 'red', name: '수학', color: '#ee88bb' }; a.selected = 'blue'; store.save(a, true);
  const b = createPlannerStore(storage, today).load(); assert.equal(b.colors[0].name, '수학'); assert.equal(b.colors[0].color, '#ee88bb'); assert.equal(b.selected, 'blue');
  assert.ok(b.cells.every(c => c === null));
});
test('오늘 과목 삭제가 어제 시간표를 지우지 않음', () => {
  const storage = memory(); const old = createPlannerStore(storage, yesterday); const a = old.load(); a.cells[0] = 'red'; old.save(a);
  const next = createPlannerStore(storage, today); const b = next.load(); b.colors = b.colors.filter(c => c.id !== 'red'); b.selected = 'blue'; next.save(b, true);
  const reloaded = old.load(); assert.equal(reloaded.cells[0], 'red'); assert.ok(!reloaded.colors.some(c => c.id === 'red'));
  assert.ok(reloaded.pageColors.some(c => c.id === 'red')); old.save(reloaded); assert.equal(old.load().cells[0], 'red');
});
test('다른 페이지에서 색칠을 저장할 때 최신 공통 색상을 덮어쓰지 않음', () => {
  const storage = memory(); const aStore = createPlannerStore(storage, yesterday); const stale = aStore.load(); aStore.save(stale);
  const bStore = createPlannerStore(storage, today); const current = bStore.load(); current.colors[0].name = '수학'; bStore.save(current, true);
  stale.cells[0] = 'red'; aStore.save(stale); assert.equal(bStore.load().colors[0].name, '수학');
});
test('기존 단일 시간표는 보존하며 새 페이지에는 복사하지 않음', () => {
  const storage = memory(); const legacy = freshState(); legacy.cells[8] = 'red'; legacy.colors[0].name = '수학';
  const original = JSON.stringify(legacy); storage.setItem(STORAGE_KEY, original);
  const store = createPlannerStore(storage, today); const a = store.load(); assert.equal(a.colors[0].name, '수학'); assert.ok(a.cells.every(c => c === null));
  store.save(a); assert.equal(storage.getItem(STORAGE_KEY), original); assert.equal(createPlannerStore(storage, null).load().cells[8], 'red');
});
test('페이지 ID 정규화 및 잘못된 ID 거부', () => {
  assert.equal(normalizePageId('42573b0b-36ef-8060-bce9-f65ee13fbb9b'), yesterday);
  assert.throws(() => normalizePageId('../something')); assert.throws(() => normalizePageId(''));
});
test('저장 공간 오류를 호출자에게 전달', () => {
  const bad = { getItem: () => null, setItem: () => { throw new Error('quota'); } };
  const store = createPlannerStore(bad, today); assert.throws(() => store.save(store.load()), /quota/);
});
test('저장된 페이지 데이터 검증', () => {
  const storage = memory(); storage.setItem(PLAN_PREFIX + today, '{"cells":[]}');
  assert.throws(() => createPlannerStore(storage, today).load());
  storage.data.delete(PLAN_PREFIX + today); storage.setItem(SHARED_KEY, '{"colors":null}'); assert.throws(() => createPlannerStore(storage, today).load());
});
