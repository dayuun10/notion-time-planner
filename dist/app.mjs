import { COUNT, STORAGE_KEY, SHARED_KEY, PLAN_PREFIX, freshState, validateState, paintRange, timeAt, normalizePageId, createPlannerStore } from './model.mjs';
const $ = id => document.getElementById(id);
let state = freshState(), gesture = null, editing = null, store = null;
const pageParameter = new URLSearchParams(location.search).get('page');
let waiting = !pageParameter && window.self !== window.top;
function notice(text) { $('notice').textContent = text; $('notice').hidden = !text; }
try {
  if (pageParameter !== null) normalizePageId(pageParameter);
  store = createPlannerStore(localStorage, pageParameter);
  state = store.load();
  if (waiting) state.cells = Array(COUNT).fill(null);
} catch { notice('저장한 계획을 불러올 수 없어요. 이 환경에서 저장 공간을 허용했는지 확인해 주세요.'); }
if (pageParameter !== null) {
  try { normalizePageId(pageParameter); } catch { waiting = true; notice('시간표 주소의 페이지 ID가 올바르지 않아요.'); }
}
if (waiting && !pageParameter) notice('이 페이지의 시간표 연결을 기다리고 있어요. 자동 연결 설정 후 페이지를 다시 열어 주세요.');
function save(paletteChanged = false) {
  try {
    if (!store) throw new Error('Storage unavailable');
    if (waiting) {
      // Palette can be edited in the template without writing an unbound plan.
      if (paletteChanged) localStorage.setItem(SHARED_KEY, JSON.stringify({ colors: state.colors, selected: state.selected }));
    } else store.save(state, paletteChanged);
    if (!waiting) notice('');
  }
  catch { notice('변경 사항을 저장하지 못했어요. 이 환경에서 저장 공간을 허용해 주세요.'); }
}
for (let row = 0; row < 24; row++) {
  const label = document.createElement('span');
  label.className = 'hour'; label.style.top = `${(row + 0.5) / 24 * 100}%`;
  label.textContent = String((row + 5) % 24).padStart(2, '0');
  $('hours').append(label);
}
const cells = Array.from({ length: COUNT }, (_, i) => {
  const cell = document.createElement('button'); cell.type = 'button'; cell.className = 'cell'; cell.dataset.index = i;
  cell.tabIndex = i === 0 ? 0 : -1; cell.disabled = waiting; $('grid').append(cell); return cell;
});
function renderGrid(values = state.cells) {
  const colorMap = new Map([...(state.pageColors ?? []), ...state.colors].map(c => [c.id, c]));
  cells.forEach((cell, i) => {
    const color = colorMap.get(values[i]);
    cell.style.backgroundColor = color?.color ?? '#ffffff';
    cell.setAttribute('aria-label', `${i >= 114 ? '다음 날 ' : ''}${timeAt(i)}–${timeAt(i + 1)}, ${color?.name ?? '비어 있음'}`);
    cell.classList.toggle('preview', !!gesture && i >= Math.min(gesture.start, gesture.end) && i <= Math.max(gesture.start, gesture.end));
  });
}
function renderPalette() {
  $('palette').replaceChildren();
  state.colors.forEach(color => {
    const row = document.createElement('div'); row.className = 'palette-row';
    const choose = document.createElement('button'); choose.type = 'button'; choose.className = 'choose'; choose.setAttribute('aria-pressed', String(state.selected === color.id)); choose.title = `${color.name} 선택`;
    const swatch = document.createElement('span'); swatch.className = 'swatch'; swatch.style.backgroundColor = color.color;
    const name = document.createElement('span'); name.className = 'palette-name'; name.textContent = color.name;
    choose.append(swatch, name);
    choose.addEventListener('click', () => { state.selected = color.id; save(true); renderPalette(); });
    const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'edit'; edit.setAttribute('aria-label', `${color.name} 편집`);
    edit.innerHTML = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="m12 4 4 4M4 12l9-9a2 2 0 0 1 3 3l-9 9-4 1z"/></svg>';
    edit.addEventListener('click', () => openEditor(color)); row.append(choose, edit); $('palette').append(row);
  });
}
function openEditor(color = null) {
  editing = color?.id ?? null;
  $('name').setCustomValidity('');
  $('name').value = color?.name ?? ''; $('color').value = color?.color ?? '#e88eb1';
  $('delete').hidden = !color; $('editor').querySelector('h1').textContent = color ? '색상 편집' : '색상 추가';
  $('editor').showModal(); $('name').focus();
}
$('add').addEventListener('click', () => openEditor());
$('cancel').addEventListener('click', () => $('editor').close());
$('edit-form').addEventListener('submit', event => {
  event.preventDefault(); const name = $('name').value.trim();
  if (!name) { $('name').setCustomValidity('이름을 입력해 주세요.'); $('name').reportValidity(); return; }
  const color = { id: editing ?? crypto.randomUUID(), name, color: $('color').value };
  if (editing) state.colors = state.colors.map(c => c.id === editing ? color : c);
  else { state.colors.push(color); state.selected = color.id; }
  save(true); renderPalette(); renderGrid(); $('editor').close();
});
$('name').addEventListener('input', () => $('name').setCustomValidity(''));
$('delete').addEventListener('click', () => {
  if (state.cells.includes(editing) && !confirm('이 색상으로 칠한 시간도 함께 지워집니다. 삭제할까요?')) return;
  state.colors = state.colors.filter(c => c.id !== editing);
  state.cells = state.cells.map(id => id === editing ? null : id);
  if (state.selected === editing) state.selected = state.colors[0]?.id ?? null;
  save(true); renderPalette(); renderGrid(); $('editor').close();
});
function focusCell(index) { cells.forEach((c, i) => c.tabIndex = i === index ? 0 : -1); cells[index].focus({ preventScroll: true }); }
function begin(index, pointerId = null) {
  if (!state.selected || waiting) return;
  gesture = { start: index, end: index, color: state.cells[index] === state.selected ? null : state.selected, pointerId };
  renderGrid(paintRange(state.cells, index, index, gesture.color));
}
function extend(index) {
  gesture.end = index; renderGrid(paintRange(state.cells, gesture.start, index, gesture.color));
}
function finish(cancel = false) {
  if (!gesture) return;
  if (!cancel) { state.cells = paintRange(state.cells, gesture.start, gesture.end, gesture.color); save(); }
  gesture = null; renderGrid();
}
function pointIndex(event) {
  const rect = $('grid').getBoundingClientRect();
  const x = Math.max(0, Math.min(rect.width - 1, event.clientX - rect.left));
  const y = Math.max(0, Math.min(rect.height - 1, event.clientY - rect.top));
  return Math.min(23, Math.floor(y / (rect.height / 24))) * 6 + Math.min(5, Math.floor(x / (rect.width / 6)));
}
$('grid').addEventListener('pointerdown', event => {
  if (event.button !== 0 || !event.isPrimary || gesture) return;
  const index = Number(event.target.closest('.cell')?.dataset.index);
  if (!Number.isInteger(index) || !state.selected) return;
  event.preventDefault(); focusCell(index); begin(index, event.pointerId); $('grid').setPointerCapture(event.pointerId);
});
$('grid').addEventListener('pointermove', event => { if (gesture?.pointerId === event.pointerId) extend(pointIndex(event)); });
$('grid').addEventListener('pointerup', event => {
  if (gesture?.pointerId !== event.pointerId) return;
  extend(pointIndex(event)); finish();
  if ($('grid').hasPointerCapture(event.pointerId)) $('grid').releasePointerCapture(event.pointerId);
});
$('grid').addEventListener('pointercancel', () => finish(true));
$('grid').addEventListener('lostpointercapture', () => finish(true));
$('grid').addEventListener('keydown', event => {
  const index = Number(event.target.dataset.index);
  if (!Number.isInteger(index)) return;
  if (event.key === 'Escape') { finish(true); return; }
  if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); if (!gesture) begin(index); finish(); return; }
  const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -6, ArrowDown: 6 }[event.key];
  if (delta === undefined) return;
  event.preventDefault(); const next = Math.max(0, Math.min(COUNT - 1, index + delta));
  if (event.shiftKey) { if (!gesture) begin(index); if (gesture) extend(next); }
  else finish();
  focusCell(next);
});
document.addEventListener('keyup', event => { if (event.key === 'Shift' && gesture?.pointerId === null) finish(); });
window.addEventListener('blur', () => finish(true));
window.addEventListener('storage', event => {
  if (!store || (event.key !== SHARED_KEY && event.key !== PLAN_PREFIX + pageParameter?.replaceAll('-', '').toLowerCase())) return;
  try {
    gesture = null; state = store.load();
    if (waiting) state.cells = Array(COUNT).fill(null);
    if ($('editor').open) $('editor').close();
    renderPalette(); renderGrid();
  } catch { notice('다른 창의 변경 사항을 불러오지 못했어요. 새로고침해 주세요.'); }
});
renderPalette(); renderGrid();
