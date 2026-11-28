import { COUNT, STORAGE_KEY, SHARED_KEY, PLAN_PREFIX, freshState, validateState, paintRange, timeAt, normalizePageId, createPlannerStore } from './model.mjs';
const $ = id => document.getElementById(id);
let state = freshState(), gesture = null, editing = null, store = null;
const pageParameter = new URLSearchParams(location.search).get('page');
let completionMode = false, completed = Array(COUNT).fill(false);
const completionKey = 'notion-time-grid-completed-v1:' + (pageParameter?.replaceAll('-', '').toLowerCase() ?? 'legacy');
let plannerDate = null;
function clockPosition(date = new Date()) {
  if (pageParameter) {
    if (!plannerDate) return NaN;
    const [year, month, day] = plannerDate.split('-').map(Number);
    return (date - new Date(year, month - 1, day, 5)) / 600000;
  }
  return ((date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60 - 300 + 1440) % 1440) / 10;
}
function completionRange(start, end, value) { return completed.map((old, i) => i >= Math.min(start, end) && i <= Math.max(start, end) && i < Math.floor(clockPosition()) ? value : old); }
try { const saved = JSON.parse(localStorage.getItem(completionKey)); if (Array.isArray(saved) && saved.length === COUNT && saved.every(v => typeof v === 'boolean')) completed = saved; } catch { notice('수행 완료 기록을 불러오지 못했어요. 저장 공간을 확인해 주세요.'); }
const clockStyle = document.createElement('style');
clockStyle.textContent = '.cell{position:relative}.cell::before,.cell::after{pointer-events:none}.cell.past{border-right-color:#8a909b;border-bottom-color:#6d7787;--past-left:0px;--past-top:0px;box-shadow:var(--past-left) 0 0 var(--past-line,#6d7787),0 var(--past-top) 0 var(--past-line,#6d7787)}.cell.past:nth-child(6n+1){--past-left:-1px}.cell.past:nth-child(-n+6){--past-top:-1px}.cell.past::before{content:"";position:absolute;inset:0;background:rgba(0,0,0,.3)}.cell.now::before{content:"";position:absolute;inset:0 auto -1px 0;width:var(--now-x);background:rgba(0,0,0,.3);z-index:1}.cell.now::after{content:"";position:absolute;top:0;bottom:0;left:var(--now-x);width:2px;background:#ef3333;z-index:3;transform:translateX(-1px)}.cell.past.done{border-right-color:#bbc4d2;border-bottom-color:#93a2b7;--past-line:#93a2b7}.cell.done::before{content:"";position:absolute;inset:0;background:rgba(0,0,0,.05)}.completion-tool{margin-top:8px;color:#30343b}.completion-tool[aria-pressed="true"]{border-color:#656e7c;background:rgba(0,0,0,.05)}';
clockStyle.textContent += 'aside{display:flex;flex-direction:column}#palette,#add{flex-shrink:0}#current-subject{margin: auto 0 0;padding-top:20px;text-align:right;font-size:.875rem;line-height:1.6;white-space:pre-line;overflow-wrap:anywhere;flex-shrink:0}';
document.head.append(clockStyle);
const currentSubject = document.createElement('p');
currentSubject.id = 'current-subject';
currentSubject.setAttribute('role', 'status');
currentSubject.setAttribute('aria-live', 'polite');
document.querySelector('aside').append(currentSubject);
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
function renderGrid(values = gesture && !gesture.completion ? paintRange(state.cells, gesture.start, gesture.end, gesture.color) : state.cells) {
  const position = clockPosition(), current = Math.floor(position);
  const done = gesture?.completion ? completionRange(gesture.start, gesture.end, gesture.markedValue) : completed;
  const colorMap = new Map([...(state.pageColors ?? []), ...state.colors].map(c => [c.id, c]));
  currentSubject.hidden = !Number.isFinite(position) || position < 0 || position >= COUNT;
  const subjectText = '현재 진행 중\n' + (waiting ? '계획 없음' : colorMap.get(state.cells[current])?.name ?? '계획 없음');
  if (currentSubject.textContent !== subjectText) currentSubject.textContent = subjectText;
  cells.forEach((cell, i) => {
    const color = colorMap.get(values[i]);
    cell.style.backgroundColor = color?.color ?? '#ffffff';
    cell.classList.toggle('past', i < current);
    cell.classList.toggle('now', i === current);
    cell.classList.toggle('done', done[i]);
    cell.style.setProperty('--now-x', ((position - current) * 100) + '%');
    cell.setAttribute('aria-label', `${i >= 114 ? '다음 날 ' : ''}${timeAt(i)}–${timeAt(i + 1)}, ${color?.name ?? '비어 있음'}${done[i] ? ', 수행 완료' : ''}`);
    cell.classList.toggle('preview', !!gesture && i >= Math.min(gesture.start, gesture.end) && i <= Math.max(gesture.start, gesture.end));
  });
}
function renderPalette() {
  $('palette').replaceChildren();
  state.colors.forEach(color => {
    const row = document.createElement('div'); row.className = 'palette-row';
    const choose = document.createElement('button'); choose.type = 'button'; choose.className = 'choose'; choose.setAttribute('aria-pressed', String(!completionMode && state.selected === color.id)); choose.title = `${color.name} 선택`;
    const swatch = document.createElement('span'); swatch.className = 'swatch'; swatch.style.backgroundColor = color.color;
    const name = document.createElement('span'); name.className = 'palette-name'; name.textContent = color.name;
    choose.append(swatch, name);
    choose.addEventListener('click', () => { completionMode = false; state.selected = color.id; save(true); renderPalette(); });
    const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'edit'; edit.setAttribute('aria-label', `${color.name} 편집`);
    edit.innerHTML = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="m12 4 4 4M4 12l9-9a2 2 0 0 1 3 3l-9 9-4 1z"/></svg>';
    edit.addEventListener('click', () => openEditor(color)); row.append(choose, edit); $('palette').append(row);
  });
  const completeButton = document.createElement('button'); completeButton.type = 'button'; completeButton.className = 'add completion-tool'; completeButton.textContent = '수행 완료'; completeButton.setAttribute('aria-pressed', String(completionMode)); completeButton.disabled = waiting;
  completeButton.addEventListener('click', () => { completionMode = !completionMode; renderPalette(); });
  $('palette').append(completeButton);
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
  if ((!state.selected && !completionMode) || waiting) return;
  if (completionMode && (!Number.isFinite(clockPosition()) || index >= Math.floor(clockPosition()))) return;
  gesture = { start: index, end: index, color: state.cells[index] === state.selected ? null : state.selected, pointerId, completion: completionMode, markedValue: !completed[index] };
  renderGrid();
}
function extend(index) {
  gesture.end = index; renderGrid();
}
function finish(cancel = false) {
  if (!gesture) return;
  if (!cancel) {
    if (gesture.completion) {
      completed = completionRange(gesture.start, gesture.end, gesture.markedValue);
      try { localStorage.setItem(completionKey, JSON.stringify(completed)); } catch { notice('수행 완료 기록을 저장하지 못했어요. 저장 공간을 확인해 주세요.'); }
    } else { state.cells = paintRange(state.cells, gesture.start, gesture.end, gesture.color); save(); }
  }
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
  if (!Number.isInteger(index) || (!state.selected && !completionMode)) return;
  event.preventDefault(); focusCell(index); begin(index, event.pointerId); if (gesture) $('grid').setPointerCapture(event.pointerId);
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

setInterval(() => renderGrid(), 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) renderGrid(); });

async function loadPlannerDate() {
  try {
    normalizePageId(pageParameter);
    const response = await fetch('/api/planner-date?page=' + encodeURIComponent(pageParameter), { cache: 'no-store', signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error('Date unavailable');
    const data = await response.json();
    let day = data.date;
    if (!day && typeof data.createdTime === 'string') {
      const created = new Date(data.createdTime);
      if (!Number.isFinite(created.getTime())) throw new Error('Invalid creation time');
      day = [created.getFullYear(), String(created.getMonth() + 1).padStart(2, '0'), String(created.getDate()).padStart(2, '0')].join('-');
    }
    if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('Invalid date');
    const [year, month, date] = day.split('-').map(Number);
    const checked = new Date(year, month - 1, date);
    if (checked.getFullYear() !== year || checked.getMonth() !== month - 1 || checked.getDate() !== date) throw new Error('Invalid date');
    plannerDate = day;
    renderGrid();
  } catch { notice('시간표 날짜를 불러오지 못했어요. 페이지를 새로고침해 주세요.'); }
}
if (pageParameter) loadPlannerDate();
