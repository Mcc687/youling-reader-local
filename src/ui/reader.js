const api = window.localReader;
const $ = id => document.getElementById(id);
let book, settings, page, line = 0, request = 0, chapterData = [], saveTimer, pendingSave;
let wasInside = false, resizing = null, scrollPauseUntil = 0;
const area = $('reading');
const showError = err => { $('read-error').hidden = false; $('read-error').textContent = err.message || String(err); };
const run = promise => Promise.resolve(promise).catch(showError);
function rgba(hex, alpha) {
  const rgb = [1,3,5].map(i => parseInt(hex.slice(i,i+2), 16));
  return `rgba(${rgb.join(',')},${alpha / 100})`;
}
function applySettings(value) {
  settings = value;
  const style = document.body.style;
  style.setProperty('--read-bg', rgba(value.background, value.backgroundOpacity));
  style.setProperty('--read-fg', rgba(value.foreground, value.textOpacity));
  style.setProperty('--read-size', `${value.fontSize}px`);
  style.setProperty('--read-height', value.lineHeight / 100);
  unveil();
}
function updateProgress() {
  if (!book) return;
  $('progress').textContent = `${book.total === 1 ? 100 : (100 * line / (book.total - 1)).toFixed(1)}%`;
  $('location').textContent = `${line + 1} / ${book.total} 段`;
  $('prev').disabled = (page?.start ?? line) === 0;
  $('next').disabled = (page?.start ?? line) + (page?.lines.length ?? 0) >= book.total;
}
function flushSave() {
  clearTimeout(saveTimer);
  if (pendingSave) { const [id, pos] = pendingSave; pendingSave = null; return api.saveLine(id, pos); }
}
function scheduleSave() {
  clearTimeout(saveTimer);
  pendingSave = [book.id, line]; saveTimer = setTimeout(() => run(flushSave()), 160);
}
async function jumpTo(target, options = {}) {
  if (!book) return;
  const id = book.id, token = ++request;
  const to = Math.max(0, Math.min(book.total - 1, target));
  const result = await api.page(id, to);
  if (token !== request || !result || book?.id !== id) return;
  page = result; line = page.start;
  const list = document.createDocumentFragment();
  for (const [i, text] of page.lines.entries()) {
    const p = document.createElement('p'); p.textContent = text; p.dataset.line = page.start + i; list.append(p);
  }
  scrollPauseUntil = performance.now() + 120;
  $('lines').replaceChildren(list);
  area.scrollTop = 0;
  $('read-error').hidden = true;
  updateProgress();
  if (options.save !== false) {
    clearTimeout(saveTimer); pendingSave = null;
    await api.saveLine(id, line);
  }
}
async function useBook(state) {
  if (!state) return;
  ++request;
  clearTimeout(saveTimer); pendingSave = null;
  if ($('chapter-dialog').open) $('chapter-dialog').close();
  if ($('jump-dialog').open) $('jump-dialog').close();
  book = state.book; chapterData = []; $('title').textContent = book.title;
  applySettings(state.settings);
  await jumpTo(book.line, { save: false });
}
function turnPage(direction) {
  if (!page || !book) return;
  if (direction > 0 && page.start + page.lines.length < book.total) run(jumpTo(page.start + page.lines.length));
  if (direction < 0 && page.start > 0) run(jumpTo(Math.max(0, page.start - settings.pageSize)));
}
function stepLine(direction) { if (book) run(jumpTo(line + direction)); }
area.addEventListener('scroll', () => {
  if (!book || !page || performance.now() < scrollPauseUntil) return;
  const top = area.getBoundingClientRect().top;
  const first = Array.from($('lines').children).find(p => p.getBoundingClientRect().bottom > top + 9);
  if (first && Number(first.dataset.line) !== line) { line = Number(first.dataset.line); updateProgress(); scheduleSave(); }
}, { passive: true });

function unveil() {
  $('surface').classList.remove('veiled'); $('veil').hidden = true;
}
function veil() {
  $('surface').classList.add('veiled'); $('veil').hidden = false;
  $('veil').textContent = settings.showMode === 'doubleclick' ? '双击继续阅读' : '';
}
$('surface').addEventListener('mouseenter', () => {
  wasInside = true;
  if (settings?.showMode === 'hover') unveil();
});
$('surface').addEventListener('mouseleave', () => {
  if (!settings || !wasInside || resizing || $('chapter-dialog').open || $('jump-dialog').open) return;
  wasInside = false;
  if (settings.showMode === 'hover' || settings.showMode === 'doubleclick') veil();
  run(api.idle());
});
$('veil').addEventListener('dblclick', unveil);
$('veil').addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') unveil(); });
$('collapsed').addEventListener('click', () => run(api.expand()));
api.onCollapse(kind => {
  $('collapsed').hidden = !kind; $('surface').hidden = Boolean(kind); $('collapsed').classList.toggle('docked', kind === 'dock');
  if (!kind) unveil();
});
api.onReveal(() => { wasInside = false; unveil(); });
const grip = $('resize');
grip.addEventListener('pointerdown', event => {
  resizing = { x: event.screenX, y: event.screenY, width: window.outerWidth, height: window.outerHeight };
  grip.setPointerCapture(event.pointerId); event.preventDefault();
});
grip.addEventListener('pointermove', event => {
  if (resizing) run(api.resize(resizing.width + event.screenX - resizing.x, resizing.height + event.screenY - resizing.y));
});
grip.addEventListener('lostpointercapture', () => { resizing = null; });

function listChapters() {
  const query = $('chapter-search').value.trim().toLowerCase();
  const filtered = chapterData.filter(c => c.title.toLowerCase().includes(query));
  $('chapter-count').textContent = filtered.length ? `${filtered.length} 章${filtered.length > 500 ? ' · 显示前 500 章' : ''}` : '没有匹配的章节。也可按进度跳转。';
  $('chapter-list').replaceChildren(...filtered.slice(0,500).map(c => {
    const b = document.createElement('button'); b.textContent = c.title;
    b.onclick = () => { $('chapter-dialog').close(); run(jumpTo(c.line)); };
    return b;
  }));
}
async function openChapters() {
  if (!book || $('chapter-dialog').open || $('jump-dialog').open) return;
  chapterData = await api.chapters(book.id); $('chapter-search').value = '';
  listChapters(); $('chapter-dialog').showModal(); $('chapter-search').focus();
}
function openJump() {
  if (!book || $('jump-dialog').open || $('chapter-dialog').open) return;
  $('jump-line').max = $('jump-range').max = book.total;
  $('jump-line').value = $('jump-range').value = line + 1;
  $('jump-dialog').showModal(); $('jump-line').select();
}
function handleKey(action) {
  if ($('chapter-dialog').open || $('jump-dialog').open) return;
  if (action === 'previous') turnPage(-1);
  else if (action === 'next') turnPage(1);
  else if (action === 'up') stepLine(-1);
  else if (action === 'down') stepLine(1);
}
document.addEventListener('keydown', e => {
  if (e.altKey || e.ctrlKey || e.metaKey || $('chapter-dialog').open || $('jump-dialog').open) return;
  const map = { ArrowLeft:'previous', PageUp:'previous', ArrowRight:'next', PageDown:'next', ArrowUp:'up', ArrowDown:'down' };
  if (Object.hasOwn(map, e.key)) { e.preventDefault(); return handleKey(map[e.key]); }
  if (e.key.toLowerCase() === 'c') run(openChapters());
  if (e.key.toLowerCase() === 'g') openJump();
  if (e.key.toLowerCase() === 'b') run(showShelf());
  if (e.key === 'Escape') run(hide());
});
async function showShelf() { await flushSave(); await api.showShelf(); }
async function hide() { await flushSave(); await api.hide(); }
$('prev').onclick = () => turnPage(-1); $('next').onclick = () => turnPage(1);
$('shelf').onclick = () => run(showShelf()); $('hide').onclick = () => run(hide());
$('chapters').onclick = () => run(openChapters()); $('chapter-close').onclick = () => $('chapter-dialog').close();
$('chapter-search').oninput = listChapters; $('jump').onclick = openJump;
$('jump-close').onclick = () => $('jump-dialog').close();
$('jump-range').oninput = () => { $('jump-line').value = $('jump-range').value; };
$('jump-line').oninput = () => { $('jump-range').value = $('jump-line').value; };
$('jump-form').onsubmit = e => { e.preventDefault(); const target = $('jump-line').valueAsNumber; if (Number.isFinite(target)) { $('jump-dialog').close(); run(jumpTo(target - 1)); } };
document.addEventListener('contextmenu', e => { if (e.target.tagName !== 'INPUT') { e.preventDefault(); run(api.menu()); } });
document.addEventListener('visibilitychange', () => { if (document.hidden) run(flushSave()); });
api.onBook(state => run(useBook(state)));
api.onSettings(value => { const old = settings?.pageSize; applySettings(value); if (book && old !== value.pageSize) run(jumpTo(line, { save:false })); });
api.onKey(handleKey);
run(api.currentBook().then(useBook));
