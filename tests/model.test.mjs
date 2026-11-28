import test from 'node:test';
import assert from 'node:assert/strict';
import { freshState, validateState, paintRange, timeAt } from '../dist/model.mjs';
test('24시간의 양 끝과 자정 경계', () => {
  assert.equal(timeAt(0), '05:00'); assert.equal(timeAt(114), '00:00'); assert.equal(timeAt(143), '04:50'); assert.equal(timeAt(144), '05:00');
});
test('7시 30분에서 8시 20분까지 양방향 연속 선택', () => {
  const before = freshState().cells;
  const painted = paintRange(before, 15, 19, 'red');
  assert.equal(painted.filter(Boolean).length, 5);
  assert.deepEqual(paintRange(before, 19, 15, 'red'), painted);
  assert.equal(painted[14], null); assert.equal(painted[20], null); assert.ok(before.every(c => c === null));
  assert.ok(paintRange(painted, 15, 19, null).every(c => c === null));
});
test('선택한 범위만 덮어쓰기', () => {
  const painted = paintRange(paintRange(freshState().cells, 0, 143, 'red'), 5, 8, 'blue');
  assert.equal(painted.filter(c => c === 'blue').length, 4); assert.equal(painted.filter(c => c === 'red').length, 140);
});
test('사용자 색상 및 저장 상태 복원, 잘못된 참조 제거', () => {
  const state = freshState(); state.colors.push({ id: 'math', name: '수학', color: '#ff88cc' }); state.selected = 'math'; state.cells[20] = 'math';
  assert.deepEqual(validateState(JSON.parse(JSON.stringify(state))), state);
  state.colors = state.colors.filter(c => c.id !== 'math'); const restored = validateState(state);
  assert.equal(restored.cells[20], null); assert.equal(restored.selected, 'red');
  assert.deepEqual(validateState({ colors: [], cells: Array(144).fill(null), selected: null }).colors, []);
});
test('잘못된 저장 데이터와 CSS 색상 거부', () => {
  assert.throws(() => validateState({})); assert.throws(() => validateState({ ...freshState(), cells: [] }));
  const bad = freshState(); bad.colors[0].color = 'url(https://example.com)'; assert.throws(() => validateState(bad));
  const duplicate = freshState(); duplicate.colors.push(duplicate.colors[0]); assert.throws(() => validateState(duplicate));
});
