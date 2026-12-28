const { app, BrowserWindow, dialog, globalShortcut, screen } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { setTimeout: pause } = require('node:timers/promises');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'youling-desktop-'));
const profile = path.join(root, 'profile');
fs.mkdirSync(profile);
app.setPath('userData', profile);
const fixture = path.join(root, '灯下测试.txt');
fs.writeFileSync(fixture, ['第一章 灯下', '<b>这是文本，不是 HTML</b>', ...Array.from({length: 18}, (_, i) => `这是一段用来验证翻页和进度的虚构文字。第 ${i+1} 段。`), '第二章 夜读', '故事结束。'].join('\n'));
const picks = [];
dialog.showOpenDialog = async (_win, options) => {
  picks.push(options.defaultPath);
  return picks.length === 1 ? { canceled: false, filePaths: [fixture] } : { canceled: true, filePaths: [] };
};
dialog.showMessageBox = async () => ({ response: 1 });
dialog.showErrorBox = (title, message) => { console.error(title, message); app.exit(1); };
require('../src/main.cjs');

const find = part => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith(`/${part}.html`));
const js = (win, code) => win.webContents.executeJavaScript(code, true);
async function until(check, label) {
  for (let i = 0; i < 120; i++) {
    if (await check()) return;
    await pause(65);
  }
  throw Error(`等待失败：${label}`);
}
async function capture(win, name) {
  if (!process.env.YOULING_QA_DIR) return;
  const img = await win.webContents.capturePage();
  fs.writeFileSync(path.join(process.env.YOULING_QA_DIR, `${name}.png`), img.toPNG());
}
const click = (win, id) => js(win, `document.getElementById(${JSON.stringify(id)}).click()`);
const pos = () => JSON.parse(fs.readFileSync(path.join(profile, 'library.json'), 'utf8')).books[0]?.line;

app.whenReady().then(async () => {
  await until(() => find('library')?.isVisible(), '打开书架窗口');
  const shelf = find('library');
  await until(() => js(shelf, '!document.querySelector("#empty").hidden'), '书架初始化');
  assert.equal(await js(shelf, 'typeof require'), 'undefined');
  assert.equal(await js(shelf, 'typeof window.localReader'), 'object');
  await capture(shelf, 'shelf-empty');
  await click(shelf, 'import');
  await until(() => js(shelf, 'document.querySelectorAll(".book-card").length === 1'), '导入 TXT');
  await capture(shelf, 'shelf-book');
  await js(shelf, 'window.localReader.importTxt("auto")');
  assert.deepEqual(picks, [undefined, root]);
  await js(shelf, 'document.querySelector(".book-cover").click()');
  await until(() => find('reader')?.isVisible(), '打开默认透明浮窗');
  const reader = find('reader');
  await until(() => js(reader, 'document.body.dataset.readerLayout === "text" && !!document.querySelector("#lines p")'), '仅正文布局');
  assert.equal(await js(reader, 'getComputedStyle(document.querySelector("#reader-top")).display'), 'none');
  assert.equal(await js(reader, 'getComputedStyle(document.querySelector("#surface")).backgroundColor'), 'rgba(37, 38, 33, 0)');
  assert.deepEqual(reader.getContentSize(), [239, 169]);
  assert.equal(reader.isAlwaysOnTop(), true);
  const initial = reader.getBounds();
  await js(reader, `(async () => {
    await window.localReader.resize('start', 300, 200, 'nw');
    await window.localReader.resize('end', 330, 216);
  })()`);
  assert.deepEqual(reader.getBounds(), { x: initial.x + 30, y: initial.y + 16, width: 209, height: 153 });
  reader.setBounds(initial);
  assert.deepEqual(await js(reader, `(() => {
    const p = document.querySelector('#lines p'), css = getComputedStyle(p);
    return [p.getBoundingClientRect().left, p.getBoundingClientRect().top, css.lineHeight, css.marginBottom];
  })()`), [0, 0, '19px', '15px']);
  await js(reader, `(() => {
    const surface = document.querySelector('#surface');
    surface.dispatchEvent(new MouseEvent('mouseenter'));
    surface.dispatchEvent(new MouseEvent('mouseleave'));
    surface.dispatchEvent(new MouseEvent('mouseenter'));
  })()`);
  assert.equal(await js(reader, 'document.querySelector("#surface").classList.contains("veiled")'), true);
  assert.equal(await js(reader, 'document.querySelector("#veil").textContent'), '');
  if (process.platform === 'win32') {
    // Alpha zero lets native double clicks through even when DOM dispatch works.
    await pause(100);
    const pixels = (await reader.webContents.capturePage()).toBitmap();
    assert.ok(pixels.length > 0);
    for (let i = 3; i < pixels.length; i += 4) assert.equal(pixels[i], 1);
  }
  await js(reader, 'document.querySelector("#veil").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))');
  assert.equal(await js(reader, 'document.querySelector("#surface").classList.contains("veiled")'), false);
  const roll = deltaY => js(reader, `document.querySelector('#reading').dispatchEvent(new WheelEvent('wheel', { deltaY: ${deltaY}, bubbles: true, cancelable: true }))`);
  await roll(120);
  await until(() => pos() === 1, '滚轮从短段落移到下一段');
  await js(reader, 'document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp" }))');
  await until(() => pos() === 0, '向上逐行回到段首');
  const key = key => js(reader, `document.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)} }))`);
  await key('PageDown');
  await until(() => pos() === 16, '按照每页段数翻页');
  await roll(-120);
  await until(() => pos() === 15, '逆向跨页滚动');
  assert.equal(await js(reader, 'document.querySelector("#reading").scrollTop'), 19);
  assert.equal(await js(reader, 'document.querySelectorAll("#lines p").length'), 7);
  await roll(120);
  await until(() => pos() === 16, '滚回下一段');
  await key('PageUp');
  await until(() => pos() === 0, '按页回到开头');
  await js(reader, 'window.localReader.showShelf()');
  await until(() => shelf.isVisible(), '返回书架以切换布局');
  await click(shelf, 'nav-settings');
  await until(() => js(shelf, 'document.querySelector("#settings").open'), '打开设置');
  await capture(shelf, 'settings');
  await js(shelf, `(() => {
    const f=document.querySelector('#settings-form').elements;
    f.readerLayout.value='panel'; f.showMode.value='always'; f.backgroundOpacity.value='100';
    f.theme.value='paper'; f.theme.dispatchEvent(new Event('change'));
    f.pageSize.value='8'; f.autoDock.checked=true; f.globalKeys.checked=true;
    f.namedItem('key-quit').value='Alt+Shift+F11';
    f.namedItem('key-boss').value='Alt+Shift+F10';
    document.querySelector('#settings-form').requestSubmit();
  })()`);
  await until(() => js(shelf, '!document.querySelector("#settings").open'), '保存设置');
  assert.equal(globalShortcut.isRegistered('Alt+Shift+F10'), true);
  assert.equal(globalShortcut.isRegistered('Alt+Shift+F11'), true);
  for (const key of ['Left', 'Right', 'Up', 'Down']) assert.equal(globalShortcut.isRegistered(key), false);
  await js(shelf, 'document.querySelector(".book-cover").click()');
  await until(() => find('reader')?.isVisible(), '打开阅读浮窗');
  await until(() => js(reader, 'document.querySelectorAll("#lines p").length === 8'), '渲染正文');
  assert.equal(await js(reader, 'document.querySelector("#lines b") === null'), true);
  assert.equal(await js(reader, 'document.querySelectorAll("#lines p")[1].textContent'), '<b>这是文本，不是 HTML</b>');
  await capture(reader, 'reader');
  await click(reader, 'next');
  await until(() => pos() === 8, '保存翻页进度');
  await click(reader, 'chapters');
  await until(() => js(reader, 'document.querySelectorAll("#chapter-list button").length === 2'), '列出章节');
  assert.equal(await js(reader, 'document.querySelector("#chapter-list [aria-current]").dataset.line'), '0');
  await js(reader, `(() => { const s=document.querySelector('#chapter-search'); s.value='夜读'; s.dispatchEvent(new Event('input')); })()`);
  assert.equal(await js(reader, 'document.querySelectorAll("#chapter-list button").length'), 1);
  await js(reader, 'document.querySelector("#chapter-list button").click()');
  await until(() => pos() === 20, '目录跳转');
  await click(reader, 'chapters');
  await until(() => js(reader, 'document.querySelector("#chapter-list [aria-current]")?.dataset.line === "20"'), '定位到当前章节');
  await click(reader, 'chapter-close');
  await click(reader, 'jump');
  await js(reader, `(() => { document.querySelector('#jump-line').value='5'; document.querySelector('#jump-form').requestSubmit(); })()`);
  await until(() => pos() === 4, '段落跳转');
  const b = reader.getBounds(); reader.setBounds({ ...b, x: screen.getDisplayMatching(b).workArea.x });
  await js(reader, `(() => { const e=document.querySelector('#surface'); e.dispatchEvent(new MouseEvent('mouseenter')); e.dispatchEvent(new MouseEvent('mouseleave')); })()`);
  await until(() => js(reader, '!document.querySelector("#collapsed").hidden'), '贴边收起');
  await click(reader, 'collapsed');
  await until(() => js(reader, 'document.querySelector("#collapsed").hidden'), '展开浮窗');
  await click(reader, 'hide');
  await until(() => !reader.isVisible(), '隐藏到托盘');
  await js(reader, 'window.localReader.showShelf()');
  await until(() => shelf.isVisible(), '恢复书架');
  await js(shelf, 'document.querySelector(".book-cover").click()');
  await until(() => reader.isVisible() && js(reader, 'document.querySelector("#lines p")?.dataset.line === "4"'), '继续上次进度');
  await click(reader, 'shelf');
  await until(() => shelf.isVisible(), '返回书架');
  await js(shelf, 'document.querySelector(".remove").click()');
  await until(() => js(shelf, 'document.querySelectorAll(".book-card").length === 0'), '删除正文副本');
  assert.equal(fs.existsSync(fixture), true);
  console.log('PASS: 本地导入、设置、浮窗、正文、翻页、目录、跳转、贴边、隐藏、进度与移除');
  app.quit();
}).catch(err => { console.error(err); app.exit(1); });
