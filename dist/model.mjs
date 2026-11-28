export const COUNT = 144;
export const STORAGE_KEY = 'notion-time-grid-v1';
export const SHARED_KEY = 'notion-time-grid-palette-v2';
export const PLAN_PREFIX = 'notion-time-grid-page-v2:';
export function freshState() {
  return { colors: [
    { id: 'red', name: '빨강', color: '#f24e4e' },
    { id: 'blue', name: '파랑', color: '#315db7' },
    { id: 'green', name: '초록', color: '#47bc50' },
    { id: 'gray', name: '회색', color: '#a5a5a0' }
  ], cells: Array(COUNT).fill(null), selected: 'red' };
}
export function validateState(data) {
  if (!data || !Array.isArray(data.colors) || !Array.isArray(data.cells) || data.cells.length !== COUNT) throw new Error('Invalid saved plan');
  const ids = new Set();
  const colors = data.colors.map(c => {
    if (!c || typeof c.id !== 'string' || !c.id || ids.has(c.id) || typeof c.name !== 'string' || !c.name.trim() || c.name.length > 30 || !/^#[0-9a-f]{6}$/i.test(c.color)) throw new Error('Invalid color');
    ids.add(c.id);
    return { id: c.id, name: c.name.trim(), color: c.color };
  });
  return { colors, cells: data.cells.map(id => ids.has(id) ? id : null), selected: ids.has(data.selected) ? data.selected : colors[0]?.id ?? null };
}
export function paintRange(cells, start, end, color) {
  const result = [...cells];
  for (let i = Math.max(0, Math.min(start, end)); i <= Math.min(COUNT - 1, Math.max(start, end)); i++) result[i] = color;
  return result;
}
export function timeAt(index) {
  const minutes = (300 + index * 10) % 1440;
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}
export function normalizePageId(value) {
  if (typeof value !== 'string' || !/^(?:[0-9a-f]{32}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.test(value)) throw new Error('Invalid page ID');
  return value.replaceAll('-', '').toLowerCase();
}
// Keep the old storage key intact: a pre-existing plan cannot be assigned to a
// particular Notion page without the owner's input.
export function createPlannerStore(storage, pageId) {
  const id = pageId ? normalizePageId(pageId) : null;
  const key = id ? PLAN_PREFIX + id : STORAGE_KEY;
  function load() {
    const legacyText = storage.getItem(STORAGE_KEY);
    const legacy = legacyText ? validateState(JSON.parse(legacyText)) : freshState();
    const sharedText = storage.getItem(SHARED_KEY);
    const shared = sharedText ? validateState({ ...JSON.parse(sharedText), cells: Array(COUNT).fill(null) }) : legacy;
    const pageText = id ? storage.getItem(key) : null;
    const page = pageText ? validateState(JSON.parse(pageText)) : (id ? { ...freshState(), cells: Array(COUNT).fill(null) } : legacy);
    return { colors: shared.colors, selected: shared.selected, cells: page.cells, pageColors: page.colors };
  }
  function save(state, paletteChanged = false) {
    const sharedText = storage.getItem(SHARED_KEY);
    const shared = paletteChanged || !sharedText ? state : validateState({ ...JSON.parse(sharedText), cells: Array(COUNT).fill(null) });
    // Per-page color snapshots preserve historical blocks when a subject is removed.
    const paletteMap = new Map([...(state.pageColors ?? []), ...shared.colors].map(c => [c.id, c]));
    const used = new Set(state.cells.filter(Boolean));
    const pageColors = [...paletteMap.values()].filter(c => used.has(c.id));
    const page = validateState({ colors: pageColors, cells: state.cells, selected: state.selected });
    if (paletteChanged || !sharedText) storage.setItem(SHARED_KEY, JSON.stringify({ colors: shared.colors, selected: shared.selected }));
    // An address without a page ID continues to use the original single plan.
    storage.setItem(key, JSON.stringify(id ? page : { colors: [...paletteMap.values()], cells: state.cells, selected: shared.selected }));
    state.pageColors = pageColors;
  }
  return { load, save };
}
