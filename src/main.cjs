const { app, BrowserWindow, dialog, globalShortcut, Menu, nativeImage, protocol, screen, session, Tray, ipcMain, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { Library, normalizeSettings, schemes, ghostReading } = require('./library.cjs');
const { resizeBounds } = require('./resize.cjs');

app.setName('Youling Reader Local');
app.setAppUserModelId('local.youling.reader');
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
protocol.registerSchemesAsPrivileged([{ scheme: 'reader', privileges: { standard: true, secure: true } }]);
const origin = 'reader://local';
const assetRoot = path.join(__dirname, 'ui');
const assets = new Map([
  ['library.html', 'text/html; charset=utf-8'], ['reader.html', 'text/html; charset=utf-8'],
  ['library.js', 'text/javascript; charset=utf-8'], ['reader.js', 'text/javascript; charset=utf-8'],
  ['style.css', 'text/css; charset=utf-8'], ['icon.svg', 'image/svg+xml'],
]);
const csp = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
let shelf, reader, tray, library, current = null, quitting = false, collapsed = null, boundsTimer, keyFailures = [];

function makeWindow(kind, opts) {
  const win = new BrowserWindow({ show: false, title: '幽灵阅读器 · 本地版', autoHideMenuBar: true,
    icon: path.join(assetRoot, 'icon.png'), ...opts,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), nodeIntegration: false, contextIsolation: true,
      sandbox: true, devTools: !app.isPackaged, spellcheck: false },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.webContents.on('will-attach-webview', event => event.preventDefault());
  win.loadURL(`${origin}/${kind}.html`).catch(err => console.error('页面加载失败', err));
  win.on('close', event => { if (!quitting) { event.preventDefault(); win.hide(); } });
  return win;
}

function showShelf() {
  if (!shelf || shelf.isDestroyed()) {
    shelf = makeWindow('library', { width: 1030, height: 720, minWidth: 600, minHeight: 510, backgroundColor: '#f4f1e8' });
    shelf.once('ready-to-show', () => shelf.show());
  } else { shelf.show(); shelf.focus(); }
}

const notify = (win, channel, payload) => { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); };
const settings = () => library.data.settings;
const summary = () => ({ books: library.list(), settings: settings(), schemes, ghostReading, keyFailures });
const currentInfo = () => current && ({ book: library.info(current), settings: settings() });
const canSend = (event, kind) => {
  const win = kind === 'library' ? shelf : reader;
  return win && event.sender === win.webContents && event.senderFrame === event.sender.mainFrame && event.senderFrame.url === `${origin}/${kind}.html`;
};
function handle(channel, kinds, fn) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!kinds.some(kind => canSend(event, kind))) throw new Error('无法验证窗口来源。');
    return fn(...args);
  });
}

function readerDimensions() {
  return settings().readerLayout === 'text'
    ? { width: 239, height: 169, minWidth: 160, minHeight: 120 }
    : { width: 580, height: 480, minWidth: 320, minHeight: 240 };
}
function validBounds(b, area) {
  if (!b || !['x','y','width','height'].every(k => Number.isInteger(b[k]))) return {};
  area ??= screen.getDisplayMatching(b).workArea;
  const { minWidth, minHeight } = readerDimensions();
  const width = Math.min(area.width, Math.max(minWidth, b.width));
  const height = Math.min(area.height, Math.max(minHeight, b.height));
  return { x: Math.max(area.x, Math.min(b.x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(b.y, area.y + area.height - height)), width, height };
}
function saveReaderBounds() {
  library.data.bounds = { ...(collapsed?.bounds || reader.getBounds()), readerLayout: settings().readerLayout };
  library.save();
}
function rememberBounds() {
  if (!reader || reader.isDestroyed() || collapsed || quitting) return;
  clearTimeout(boundsTimer);
  boundsTimer = setTimeout(() => {
    if (collapsed || !reader || reader.isDestroyed()) return;
    saveReaderBounds();
  }, 230);
}
function applyTopmost() {
  // Windows can drop the topmost flag when a frameless window is shown again.
  if (process.platform === 'win32') reader.setAlwaysOnTop(settings().alwaysOnTop, 'normal');
  else reader.setAlwaysOnTop(settings().alwaysOnTop);
}
function configureReader() {
  if (!reader) return;
  reader.setSkipTaskbar(!settings().taskbar);
  reader.setOpacity(settings().opacity / 100);
  applyTopmost();
  notify(reader, 'reader:settings', settings());
}
function expand() {
  if (!reader || !collapsed) return;
  const old = collapsed.bounds;
  reader.setResizable(true);
  const { minWidth, minHeight } = readerDimensions();
  reader.setMinimumSize(minWidth, minHeight);
  reader.setBounds(validBounds(old));
  collapsed = null;
  configureReader();
  notify(reader, 'reader:collapse', null);
}
function shrink(kind, side) {
  if (!reader || collapsed) return;
  const bounds = reader.getBounds();
  const area = screen.getDisplayMatching(bounds).workArea;
  const width = kind === 'icon' ? 54 : 44;
  const height = kind === 'icon' ? 54 : 108;
  const x = side === 'left' ? area.x : side === 'right' ? area.x + area.width - width : bounds.x;
  collapsed = { bounds, kind };
  reader.setMinimumSize(width, height);
  reader.setBounds({ x, y: Math.max(area.y, Math.min(bounds.y, area.y + area.height - height)), width, height });
  reader.setResizable(false);
  reader.setOpacity(1);
  notify(reader, 'reader:collapse', kind);
}
function reveal() {
  if (!reader) { showShelf(); return; }
  expand();
  notify(reader, 'reader:reveal');
  if (shelf) shelf.hide();
  reader.show(); applyTopmost(); reader.focus();
}
function toggleReader() {
  if (reader?.isVisible() && !collapsed) reader.hide();
  else reveal();
}
function hideIdle() {
  if (!reader?.isVisible() || collapsed) return;
  const b = reader.getBounds();
  const a = screen.getDisplayMatching(b).workArea;
  if (settings().autoDock && b.x <= a.x + 12) return shrink('dock', 'left');
  if (settings().autoDock && b.x + b.width >= a.x + a.width - 12) return shrink('dock', 'right');
  if (settings().showMode === 'icon') shrink('icon');
  if (settings().showMode === 'hide') reader.hide();
}
function openBook(id) {
  const { book } = library.content(id);
  library.record(id, book.line, true);
  current = id;
  if (!reader || reader.isDestroyed()) {
    const size = readerDimensions();
    const saved = library.data.bounds;
    const bounds = saved && (saved.readerLayout ?? 'panel') !== settings().readerLayout ? { ...saved, ...size } : saved;
    reader = makeWindow('reader', { ...size, frame: false, thickFrame: false, maximizable: false,
      transparent: true, hasShadow: false, roundedCorners: false, resizable: true, backgroundColor: '#00000000',
      skipTaskbar: !settings().taskbar, alwaysOnTop: settings().alwaysOnTop, ...validBounds(bounds) });
    reader.on('move', rememberBounds);
    reader.on('resize', rememberBounds);
    reader.once('ready-to-show', reveal);
    configureReader();
  } else {
    notify(reader, 'reader:book', currentInfo());
    reveal();
  }
  notify(shelf, 'library:changed');
  return true;
}

function registerKeys() {
  globalShortcut.unregisterAll();
  keyFailures = [];
  if (!settings().globalKeys) return;
  for (const [action, key] of Object.entries(settings().shortcuts)) {
    if (!key) continue;
    try {
      const ok = globalShortcut.register(key, () => {
        if (action === 'boss') toggleReader();
        else if (action === 'quit') app.quit();
        else if (reader?.isVisible() && !collapsed) notify(reader, 'reader:key', action);
      });
      if (!ok) keyFailures.push(key);
    } catch { keyFailures.push(key); }
  }
}

function setupIpc() {
  handle('library:get', ['library'], summary);
  handle('library:import', ['library'], async encoding => {
    const defaultPath = await library.importDirectory();
    const pick = await dialog.showOpenDialog(shelf, { title: '导入 TXT', ...(defaultPath ? { defaultPath } : {}),
      properties: ['openFile', 'multiSelections'], filters: [{ name: '文本文件', extensions: ['txt'] }] });
    const result = { added: 0, duplicates: 0, failures: [] };
    if (!pick.canceled) {
      try { library.rememberImport(pick.filePaths); }
      catch { console.warn('未能保存导入目录，将继续导入。'); }
      for (const filename of pick.filePaths) {
        try { const { duplicate } = await library.importTxt(filename, encoding); result[duplicate ? 'duplicates' : 'added']++; }
        catch (err) { result.failures.push(`${path.basename(filename)}：${err.message}`); }
      }
    }
    return { ...result, canceled: pick.canceled, books: library.list() };
  });
  handle('library:open', ['library'], openBook);
  handle('library:remove', ['library'], async id => {
    const book = library.info(id);
    const { response } = await dialog.showMessageBox(shelf, { type: 'question', message: `从书架移除《${book.title}》？`,
      detail: '应用中的正文副本和阅读进度将被删除。原始 TXT 文件会保留。', buttons: ['取消', '移除'], cancelId: 0, defaultId: 0 });
    if (response === 1) {
      if (current === id) { current = null; if (reader) { expand(); reader.destroy(); reader = null; } }
      library.remove(id);
    }
    return library.list();
  });
  handle('library:settings', ['library'], (raw, resetSize) => {
    const previous = settings();
    library.data.settings = normalizeSettings(raw);
    if (app.isPackaged && previous.openAtLogin !== settings().openAtLogin) {
      app.setLoginItemSettings({ openAtLogin: settings().openAtLogin });
    }
    registerKeys(); expand();
    const resize = previous.readerLayout !== settings().readerLayout || (resetSize === true && settings().readerLayout === 'text');
    if (reader && resize) {
      const { width, height, minWidth, minHeight } = readerDimensions();
      reader.setMinimumSize(minWidth, minHeight);
      reader.setBounds(validBounds({ ...reader.getBounds(), width, height }));
      saveReaderBounds();
    } else {
      if (resize && library.data.bounds) {
        const { width, height } = readerDimensions();
        library.data.bounds = { ...library.data.bounds, width, height, readerLayout: settings().readerLayout };
      }
      library.save();
    }
    configureReader();
    return { settings: settings(), keyFailures };
  });
  handle('library:folder', ['library'], () => shell.openPath(library.root));
  handle('reader:get', ['reader'], currentInfo);
  handle('reader:page', ['reader'], (id, line) => {
    const count = settings().readerLayout === 'text' ? Math.max(31, settings().pageSize) : settings().pageSize;
    return current === id ? library.page(id, line, count) : null;
  });
  handle('reader:chapters', ['reader'], id => current === id ? library.content(id).chapters : []);
  handle('reader:save', ['reader'], (id, line) => {
    if (current === id) { library.record(id, line); notify(shelf, 'library:changed'); }
  });
  handle('reader:shelf', ['reader'], () => { expand(); reader?.hide(); showShelf(); });
  handle('reader:hide', ['reader'], () => reader?.hide());
  handle('reader:idle', ['reader'], hideIdle);
  handle('reader:expand', ['reader'], expand);
  let sizing;
  handle('reader:resize', ['reader'], (phase, x, y, edge) => {
    if (phase === 'cancel') { sizing = null; return; }
    if (!reader || collapsed || !Number.isFinite(x) || !Number.isFinite(y)) return;
    if (phase === 'start' && ['n','s','w','e','nw','ne','sw','se'].includes(edge)) {
      const bounds = reader.getBounds();
      sizing = { window: reader, bounds, x, y, edge, area: screen.getDisplayMatching(bounds).workArea };
      return;
    }
    if (sizing?.window !== reader || (phase !== 'move' && phase !== 'end')) return;
    const next = resizeBounds(sizing.bounds, sizing.edge, x - sizing.x, y - sizing.y, sizing.area, readerDimensions());
    reader.setBounds(next);
    if (phase === 'end') { sizing = null; rememberBounds(); }
  });
  handle('reader:move', ['reader'], (grabX, grabY, screenX, screenY) => {
    if (!reader || collapsed || settings().readerLayout !== 'text' ||
        ![grabX, grabY, screenX, screenY].every(Number.isFinite)) return;
    const bounds = reader.getBounds();
    const cursor = { x: Math.round(screenX), y: Math.round(screenY) };
    const area = screen.getDisplayNearestPoint(cursor).workArea;
    const x = cursor.x - Math.round(Math.max(0, Math.min(grabX, bounds.width)));
    const y = cursor.y - Math.round(Math.max(0, Math.min(grabY, bounds.height)));
    const position = validBounds({ ...bounds, x, y }, area);
    reader.setPosition(position.x, position.y);
  });
  handle('reader:menu', ['reader'], () => new Promise(resolve => {
    const items = [
      { label: '章节目录', click: () => notify(reader, 'reader:key', 'chapters') },
      { label: '跳转阅读进度', click: () => notify(reader, 'reader:key', 'jump') },
      { type: 'separator' },
      { label: '打开书架与设置', click: () => { expand(); reader.hide(); showShelf(); } },
      { label: '隐藏浮窗', click: () => reader.hide() },
      { type: 'separator' },
      { label: '退出', click: () => app.quit() },
    ];
    Menu.buildFromTemplate(items).popup({ window: reader, callback: resolve });
  }));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', showShelf);
  app.on('activate', showShelf);
  app.on('window-all-closed', () => {});
  app.on('before-quit', () => {
    quitting = true;
    clearTimeout(boundsTimer);
    if (reader && !reader.isDestroyed()) saveReaderBounds();
    else if (library) library.save();
    globalShortcut.unregisterAll();
  });
  app.whenReady().then(() => {
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (_details, callback) => callback({ cancel: true }));
    protocol.handle('reader', async request => {
      const u = new URL(request.url);
      const file = u.pathname.slice(1);
      if (u.host !== 'local' || request.method !== 'GET' || !assets.has(file)) return new Response('Not found', { status: 404 });
      const content = await fs.promises.readFile(path.join(assetRoot, file));
      return new Response(content, { headers: { 'Content-Type': assets.get(file), 'Content-Security-Policy': csp } });
    });
    library = new Library(app.getPath('userData'));
    setupIpc(); registerKeys();
    const trayIcon = nativeImage.createFromPath(path.join(assetRoot, 'icon.png')).resize({ width: 24, height: 24 });
    tray = new Tray(trayIcon);
    tray.setToolTip('幽灵阅读器 · 本地版');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: '打开书架', click: showShelf }, { label: '显示或隐藏阅读浮窗', click: toggleReader },
      { type: 'separator' }, { label: '退出', click: () => app.quit() },
    ]));
    tray.on('double-click', showShelf);
    showShelf();
  }).catch(err => { console.error(err); dialog.showErrorBox('幽灵阅读器无法启动', err.message); app.exit(1); });
}
