const api = window.localReader;
const $ = id => document.getElementById(id);
let books = [], settings, schemes, ghostReading;
const actions = ['boss', 'quit', 'previous', 'next', 'up', 'down'];
const fields = ['readerLayout','theme','background','foreground','fontSize','lineHeight','pageSize','opacity','textOpacity','backgroundOpacity','showMode','alwaysOnTop','taskbar','autoDock','globalKeys','openAtLogin'];
const notice = (message, error = false) => {
  $('notice').textContent = message;
  $('notice').hidden = !message;
  $('notice').classList.toggle('error', error);
};
const create = (tag, cls, text) => {
  const node = document.createElement(tag);
  node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};
function button(cls, text, action) {
  const b = create('button', cls, text);
  b.type = 'button'; b.addEventListener('click', action);
  return b;
}
function render() {
  const query = $('search').value.trim().toLowerCase();
  const shown = books.filter(book => book.title.toLowerCase().includes(query));
  $('count').textContent = books.length;
  $('book-grid').replaceChildren();
  $('empty').hidden = shown.length > 0;
  $('empty-title').textContent = query ? '没有找到匹配的书' : '书架还空着';
  $('empty-copy').textContent = query ? '试试换个书名关键词。' : '导入一本 TXT，让阅读从这里开始。';
  $('empty-import').hidden = Boolean(query);
  for (const [index, book] of shown.entries()) {
    const card = create('article', `book-card palette-${index % 4}`);
    const cover = button('book-cover', undefined, () => openBook(book.id));
    cover.setAttribute('aria-label', `阅读《${book.title}》`);
    cover.append(create('span', 'cover-type', 'TXT / 本地'), create('strong', '', book.title), create('span', 'cover-mark', '▤'));
    const pct = book.total === 1 ? (book.opened ? 100 : 0) : Math.round(100 * book.line / (book.total - 1));
    const bar = document.createElement('progress'); bar.max = 100; bar.value = pct; bar.setAttribute('aria-label', '阅读进度');
    const foot = create('div', 'card-foot');
    foot.append(create('span', 'book-meta', `${book.total.toLocaleString('zh-CN')} 段 · ${pct}%`), button('text-button remove', '移除', async () => {
      try { books = await api.removeBook(book.id); render(); }
      catch (err) { notice(err.message, true); }
    }));
    card.append(cover, bar, foot); $('book-grid').append(card);
  }
}
async function refresh() {
  ({ books, settings, schemes, ghostReading } = await api.library()); render();
}
async function openBook(id) { try { await api.openBook(id); } catch (err) { notice(err.message, true); } }
async function importBooks() {
  if ($('import').disabled) return;
  $('import').disabled = $('empty-import').disabled = true;
  $('import').textContent = '正在导入…';
  try {
    const result = await api.importTxt($('encoding').value);
    if (!result.canceled) {
      books = result.books;
      $('search').value = '';
      render();
      notice([`已导入 ${result.added} 本`, result.duplicates && `跳过 ${result.duplicates} 本重复书籍`, ...result.failures].filter(Boolean).join('；'), Boolean(result.failures.length));
    }
  } catch (err) { notice(err.message, true); }
  finally { $('import').disabled = $('empty-import').disabled = false; $('import').textContent = '＋ 导入 TXT'; }
}
const form = $('settings-form');
let resetSize = false;
const field = name => form.elements.namedItem(name);
function fillSettings(values) {
  for (const [name, value] of Object.entries(values)) {
    if (!fields.includes(name)) continue;
    const el = field(name);
    if (el.type === 'checkbox') el.checked = value; else el.value = value;
  }
}
function openSettings() {
  if (!settings) return;
  resetSize = false;
  fillSettings(settings);
  for (const name of actions) field(`key-${name}`).value = settings.shortcuts[name];
  $('settings').showModal();
}
$('ghost-preset').addEventListener('click', () => {
  fillSettings(ghostReading);
  resetSize = true;
});
field('theme').addEventListener('change', () => {
  const theme = schemes?.[field('theme').value];
  if (theme) { field('background').value = theme.background; field('foreground').value = theme.foreground; }
});
for (const name of ['background','foreground']) field(name).addEventListener('input', () => { field('theme').value = 'custom'; });
form.addEventListener('submit', async event => {
  event.preventDefault();
  const value = {};
  for (const name of fields) {
    const el = field(name);
    value[name] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? el.valueAsNumber : el.value;
  }
  value.shortcuts = Object.fromEntries(actions.map(name => [name, field(`key-${name}`).value]));
  $('save-settings').disabled = true;
  try {
    const result = await api.saveSettings(value, resetSize);
    settings = result.settings; $('settings').close();
    notice(result.keyFailures.length ? `设置已保存。无法注册：${result.keyFailures.join('、')}` : '阅读设置已保存。', Boolean(result.keyFailures.length));
  } catch (err) { $('settings').close(); notice(err.message, true); }
  finally { $('save-settings').disabled = false; }
});
for (const id of ['cancel-settings','cancel-footer']) $(id).addEventListener('click', () => $('settings').close());
$('nav-settings').addEventListener('click', openSettings);
$('nav-books').addEventListener('click', () => { $('search').value = ''; render(); $('search').focus(); });
$('import').addEventListener('click', importBooks);
$('empty-import').addEventListener('click', importBooks);
$('search').addEventListener('input', render);
$('data-folder').addEventListener('click', async () => {
  try { const error = await api.openFolder(); if (error) notice(error, true); }
  catch (err) { notice(err.message, true); }
});
api.onLibraryChanged(() => refresh().catch(err => notice(err.message, true)));
refresh().catch(err => notice(err.message, true));
