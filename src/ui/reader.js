const api = window.localReader;
const $ = id => document.getElementById(id);
let book, settings, page, line = 0, request = 0, chapterData = [], saveTimer, pendingSave;
let wasInside = false, resizing = null, drag = null, menuOpen = false;
let scrollPauseUntil = 0;
let progressTimer;
let readingSteps = Promise.resolve();
let readingPositionVersion = 0;
const area = $('reading');
const surface = $('surface');
const showError = err => { $('read-error').hidden = false; $('read-error').textContent = err.message || String(err); };
const run = promise => Promise.resolve(promise).catch(showError);
function rgba(hex, alpha) {
  const rgb = [1,3,5].map(i => parseInt(hex.slice(i,i+2), 16));
  return `rgba(${rgb.join(',')},${alpha / 100})`;
}
function applySettings(value) {
  $('step-progress').hidden = true;
  settings = value;
  document.body.dataset.readerLayout = value.readerLayout;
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
  $('next').disabled = (page?.start ?? line) + settings.pageSize >= book.total;
}
function flushSave() {
  clearTimeout(saveTimer);
  if (pendingSave) { const [id, pos] = pendingSave; pendingSave = null; return api.saveLine(id, pos); }
}
function scheduleSave() {
  clearTimeout(saveTimer);
  pendingSave = [book.id, line]; saveTimer = setTimeout(() => run(flushSave()), 160);
}
function flashProgress() {
  const label = $('step-progress');
  if (settings.readerLayout !== 'text' || !$('veil').hidden) return;
  label.textContent = (line * 100 / book.total).toFixed(2) + '%';
  label.hidden = false;
  clearTimeout(progressTimer);
  progressTimer = setTimeout(() => { label.hidden = true; }, 400);
}
async function jumpTo(target, options = {}) {
  if (!book) return;
  if (!options.readingStep) readingPositionVersion++;
  const id = book.id, token = ++request;
  const to = Math.max(0, Math.min(book.total - 1, target));
  const result = await api.page(id, to);
  if (token !== request || !result || book?.id !== id) return;
  const moved = line !== result.start;
  page = result; line = page.start;
  const list = document.createDocumentFragment();
  for (const [i, text] of page.lines.entries()) {
    const p = document.createElement('p'); p.textContent = text; p.dataset.line = page.start + i; list.append(p);
  }
  scrollPauseUntil = performance.now() + 120;
  $('lines').replaceChildren(list);
  area.scrollTop = 0;
  if (options.fromEnd) {
    const first = $('lines').firstElementChild;
    area.scrollTop = (visualLineCount(first) - 1) * lineHeight(first);
  }
  $('read-error').hidden = true;
  updateProgress();
  if (moved && (options.readingStep || options.save !== false)) flashProgress();
  if (options.readingStep) scheduleSave();
  else if (options.save !== false) {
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
  if (!page || !book) return false;
  const start = settings.readerLayout === 'text' ? line : page.start;
  const next = start + settings.pageSize;
  if (direction > 0 && next < book.total) run(jumpTo(next));
  else if (direction < 0 && start > 0) run(jumpTo(Math.max(0, start - settings.pageSize)));
  else return false;
  return true;
}
function stepLine(direction) { if (book) run(jumpTo(line + direction)); }
const lineHeight = paragraph => parseFloat(getComputedStyle(paragraph).lineHeight);
const visualLineCount = paragraph => Math.max(1, Math.round(paragraph.getBoundingClientRect().height / lineHeight(paragraph)));

async function moveReadingLine(direction) {
  const paragraphs = $('lines');
  const paragraph = paragraphs.firstElementChild;
  if (!paragraph) return;
  const height = lineHeight(paragraph);
  const row = Math.round(area.scrollTop / height);
  const targetRow = row + direction;
  if (targetRow >= 0 && targetRow < visualLineCount(paragraph)) {
    area.scrollTop = targetRow * height;
    return;
  }

  const target = line + direction;
  if (target < 0 || target >= book.total) return;
  // Refresh the lookahead at every paragraph so a page boundary never empties the viewport.
  await jumpTo(target, { fromEnd: direction < 0, readingStep: true });
}

function queueReadingLine(direction) {
  const id = book?.id;
  const generation = readingPositionVersion;
  readingSteps = readingSteps.then(async () => {
    // A chapter jump or settings change supersedes queued scroll input.
    if (!page || !id || book?.id !== id || settings?.readerLayout !== 'text' || generation !== readingPositionVersion) return;
    await moveReadingLine(direction);
  }).catch(showError);
}

area.addEventListener('scroll', () => {
  if (!book || !page || settings?.readerLayout === 'text' || performance.now() < scrollPauseUntil) return;
  const top = area.getBoundingClientRect().top;
  const first = Array.from($('lines').children).find(p => p.getBoundingClientRect().bottom > top + 9);
  if (first && Number(first.dataset.line) !== line) { line = Number(first.dataset.line); updateProgress(); scheduleSave(); }
}, { passive: true });
surface.addEventListener('wheel', event => {
  if (settings?.readerLayout !== 'text' || !event.deltaY) return;
  event.preventDefault();
  queueReadingLine(Math.sign(event.deltaY));
}, { passive: false });

function unveil() {
  surface.classList.remove('veiled'); $('veil').hidden = true;
}
function veil() {
  $('step-progress').hidden = true;
  surface.classList.add('veiled'); $('veil').hidden = false;
  $('veil').textContent = settings.readerLayout === 'panel' && settings.showMode === 'doubleclick' ? '双击继续阅读' : '';
}
surface.addEventListener('mouseenter', () => {
  wasInside = true;
  if (settings?.showMode === 'hover') unveil();
});
function leaveReader() {
  if (!settings || !wasInside || resizing || drag || menuOpen || $('chapter-dialog').open || $('jump-dialog').open) return;
  wasInside = false;
  if (settings.showMode === 'hover' || settings.showMode === 'doubleclick') veil();
  run(api.idle());
}
surface.addEventListener('mouseleave', leaveReader);
$('veil').addEventListener('dblclick', unveil);
$('veil').addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') unveil(); });
$('collapsed').addEventListener('click', () => run(api.expand()));
api.onCollapse(kind => {
  $('collapsed').hidden = !kind; $('surface').hidden = Boolean(kind); $('collapsed').classList.toggle('docked', kind === 'dock');
  if (!kind) unveil();
});
api.onReveal(() => { wasInside = false; unveil(); });

surface.addEventListener('pointerdown', event => {
  if (settings?.readerLayout !== 'text' || event.button !== 0 || !event.isPrimary) return;
  if (event.target.closest('#resize')) return;
  wasInside = true;
  drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, screenX: event.screenX, screenY: event.screenY };
  (event.target === $('veil') ? $('veil') : area).setPointerCapture(event.pointerId);
});
function moveDrag(event) {
  const current = drag;
  if (!current || event.pointerId !== current.pointerId) return;
  if (current.screenX === event.screenX && current.screenY === event.screenY) return;
  current.screenX = event.screenX; current.screenY = event.screenY;
  run(api.move(current.x, current.y, event.screenX, event.screenY));
}
surface.addEventListener('pointermove', event => {
  if (event.buttons & 1) moveDrag(event);
});
surface.addEventListener('pointerup', moveDrag);
surface.addEventListener('lostpointercapture', event => {
  if (drag?.pointerId !== event.pointerId) return;
  drag = null;
});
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
  if (action === 'chapters') { unveil(); run(openChapters()); }
  else if (action === 'jump') { unveil(); openJump(); }
  else if (action === 'page-up') turnPage(-1);
  else if (action === 'page-down') turnPage(1);
  else if (action === 'previous' || action === 'next') {
    const direction = action === 'previous' ? -1 : 1;
    if (settings?.readerLayout === 'text') stepLine(direction);
    else turnPage(direction);
  } else if (action === 'up' || action === 'down') {
    const direction = action === 'up' ? -1 : 1;
    if (settings?.readerLayout === 'text') queueReadingLine(direction);
    else stepLine(direction);
  }
}
document.addEventListener('keydown', e => {
  if (e.altKey || e.ctrlKey || e.metaKey || $('chapter-dialog').open || $('jump-dialog').open) return;
  const map = { ArrowLeft:'previous', PageUp:'page-up', ArrowRight:'next', PageDown:'page-down', ArrowUp:'up', ArrowDown:'down' };
  if (Object.hasOwn(map, e.key)) { e.preventDefault(); return handleKey(map[e.key]); }
  if (e.key.toLowerCase() === 'c') handleKey('chapters');
  if (e.key.toLowerCase() === 'g') handleKey('jump');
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
document.addEventListener('contextmenu', event => {
  if (event.target.closest('input, dialog')) return;
  event.preventDefault();
  menuOpen = true;
  run(api.menu().finally(() => { menuOpen = false; }));
});
document.addEventListener('visibilitychange', () => { if (document.hidden) run(flushSave()); });
api.onBook(state => run(useBook(state)));
api.onSettings(value => {
  const previous = settings;
  applySettings(value);
  const changed = ['readerLayout', 'pageSize', 'fontSize', 'lineHeight'].some(key => previous?.[key] !== value[key]);
  if (book && changed) run(jumpTo(line, { save: false }));
});
api.onKey(handleKey);
run(api.currentBook().then(useBook));
