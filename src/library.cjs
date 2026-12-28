const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const MAX_BYTES = 32 * 1024 * 1024;
const ID = /^[a-f0-9]{64}$/;
const schemes = Object.freeze({
  dusk: { background: '#252621', foreground: '#f0ebd9' },
  paper: { background: '#f8f1df', foreground: '#35322b' },
  mist: { background: '#e1e8df', foreground: '#293b34' },
  contrast: { background: '#101820', foreground: '#f4f7fa' },
});
const shortcuts = Object.freeze({ boss: 'Alt+`', quit: 'Ctrl+`' });
const panelReading = Object.freeze({
  readerLayout: 'panel', theme: 'dusk', ...schemes.dusk, opacity: 100, textOpacity: 100, backgroundOpacity: 100,
  fontSize: 19, lineHeight: 175, pageSize: 16, alwaysOnTop: true, taskbar: false, autoDock: false, showMode: 'always',
});
const ghostReading = Object.freeze({
  ...panelReading, readerLayout: 'text', theme: 'custom', foreground: '#000000', backgroundOpacity: 0,
  textOpacity: 53.33, fontSize: 16, lineHeight: 118.75, showMode: 'doubleclick',
});
const bounded = (n, lo, hi, fallback) => Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.trunc(n))) : fallback;
const percent = (n, lo, hi, fallback) => Number.isFinite(n) ? Math.round(Math.max(lo, Math.min(hi, n)) * 100) / 100 : fallback;
const color = (x, fallback) => typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x) ? x : fallback;

function normalizeSettings(raw = {}) {
  if (!raw || typeof raw !== 'object') raw = {};
  const defaults = raw.readerLayout === 'panel' ? panelReading : ghostReading;
  const keys = raw.shortcuts && typeof raw.shortcuts === 'object' ? raw.shortcuts : {};
  return {
    readerLayout: defaults.readerLayout,
    theme: Object.hasOwn(schemes, raw.theme) || raw.theme === 'custom' ? raw.theme : defaults.theme,
    background: color(raw.background, defaults.background), foreground: color(raw.foreground, defaults.foreground),
    opacity: bounded(raw.opacity, 20, 100, defaults.opacity),
    textOpacity: percent(raw.textOpacity, 5, 100, defaults.textOpacity),
    backgroundOpacity: bounded(raw.backgroundOpacity, 0, 100, defaults.backgroundOpacity),
    fontSize: bounded(raw.fontSize, 12, 42, defaults.fontSize),
    lineHeight: percent(raw.lineHeight, 110, 260, defaults.lineHeight),
    pageSize: bounded(raw.pageSize, 4, 40, defaults.pageSize),
    alwaysOnTop: raw.alwaysOnTop !== false, taskbar: raw.taskbar === true, autoDock: raw.autoDock === true,
    showMode: ['always', 'hover', 'doubleclick', 'icon', 'hide'].includes(raw.showMode) ? raw.showMode : defaults.showMode,
    globalKeys: raw.globalKeys === true, openAtLogin: raw.openAtLogin === true,
    shortcuts: Object.fromEntries(Object.entries(shortcuts).map(([k, d]) => {
      const v = keys[k];
      if (typeof v === 'string' && /(?:^|\+)\s*(?:arrow)?(?:left|right|up|down)\s*$/i.test(v)) return [k, ''];
      return [k, typeof v === 'string' && /^[A-Za-z0-9+`\- ]{0,38}$/.test(v) ? v.trim() : d];
    })),
  };
}

function decodeTxt(bytes, encoding = 'auto') {
  if (encoding !== 'auto') return new TextDecoder(encoding, { fatal: true }).decode(bytes);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le', { fatal: true }).decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be', { fatal: true }).decode(bytes);
  // Chinese UTF-16 may have few NULs; BOM-less files can be selected explicitly.
  const n = Math.min(bytes.length, 256);
  let odd = 0, even = 0;
  for (let i = 0; i < n; i++) if (bytes[i] === 0) i % 2 ? odd++ : even++;
  if (n >= 8 && odd > n / 5 && even < n / 16) return new TextDecoder('utf-16le', { fatal: true }).decode(bytes);
  if (n >= 8 && even > n / 5 && odd < n / 16) return new TextDecoder('utf-16be', { fatal: true }).decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { return new TextDecoder('gb18030', { fatal: true }).decode(bytes); }
}

function splitLines(text) {
  if (text.includes('\u0000')) throw new Error('文件含有无法显示的空字符，请指定正确的编码。');
  return text.split(/\r\n|\n|\r/).map(s => s.trimEnd()).filter(s => s.trim());
}

const heading = /^\s*(?:(?:第\s*[0-9０-９零〇一二三四五六七八九十百千万两壹贰叁肆伍陆柒捌玖拾佰仟]+\s*[章节卷回集部篇])|(?:[0-9０-９]{1,5}[、．.]\s*)|(?:序章|序言|楔子|前言|引子|尾声|后记|番外(?:篇)?)(?:\s|$|[：:、])|(?:chapter\s+(?:\d+|[ivxlcdm]+)\b))/iu;
function findChapters(lines) {
  return lines.flatMap((line, index) => line.length <= 100 && heading.test(line) ? [{ line: index, title: line.trim() }] : []);
}

function atomicJSON(file, value) {
  const temp = `${file}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(value), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(temp, file);
}

class Library {
  constructor(root) {
    this.root = root;
    this.file = path.join(root, 'library.json');
    this.contents = path.join(root, 'books');
    fs.mkdirSync(this.contents, { recursive: true });
    this.cache = new Map();
    let previous;
    try { previous = JSON.parse(fs.readFileSync(this.file, 'utf8')); }
    catch (err) {
      if (err.code !== 'ENOENT') {
        if (!(err instanceof SyntaxError)) throw err;
        fs.renameSync(this.file, path.join(root, `library-recovery-${Date.now()}.json`));
      }
    }
    const saved = previous?.settings;
    const settings = saved && !Object.hasOwn(saved, 'readerLayout') ? { ...saved, readerLayout: 'panel' } : saved;
    this.data = { books: [], settings: normalizeSettings(settings), bounds: previous?.bounds ?? null };
    this.importFile = path.join(root, 'import-folder.json');
    for (const b of Array.isArray(previous?.books) ? previous.books : []) {
      if (b && typeof b.id === 'string' && ID.test(b.id) && typeof b.title === 'string' && Number.isInteger(b.total) && b.total > 0) {
        this.data.books.push({ ...b, line: bounded(b.line, 0, b.total - 1, 0) });
      }
    }
  }

  save() { atomicJSON(this.file, this.data); }
  async importDirectory() {
    try {
      const folder = JSON.parse(await fs.promises.readFile(this.importFile, 'utf8'));
      if (typeof folder === 'string' && path.isAbsolute(folder) && (await fs.promises.stat(folder)).isDirectory()) return folder;
    } catch { /* Missing, unreadable or stale preference: use the system picker default. */ }
  }
  rememberImport(files) {
    if (!files?.length) return;
    const folder = path.dirname(files[0]);
    if (path.isAbsolute(folder)) atomicJSON(this.importFile, folder);
  }
  list() { return [...this.data.books].sort((a, b) => (b.opened || b.added) - (a.opened || a.added)); }
  info(id) {
    const b = typeof id === 'string' && ID.test(id) && this.data.books.find(x => x.id === id);
    if (!b) throw new Error('书架中找不到这本书。');
    return b;
  }

  add(title, text) {
    const lines = splitLines(text);
    if (!lines.length) throw new Error('文件没有可阅读的正文。');
    const id = createHash('sha256').update(JSON.stringify(lines)).digest('hex');
    const existing = this.data.books.find(b => b.id === id);
    if (existing && fs.existsSync(path.join(this.contents, `${id}.json`))) return { book: existing, duplicate: true };
    const book = existing || { id, title: title.slice(0, 200) || '未命名', total: lines.length, line: 0, added: Date.now(), opened: null };
    atomicJSON(path.join(this.contents, `${id}.json`), { lines, chapters: findChapters(lines) });
    if (!existing) this.data.books.push(book);
    this.save();
    return { book, duplicate: Boolean(existing) };
  }

  async importTxt(filename, encoding) {
    if (!['auto', 'utf-8', 'gb18030', 'utf-16le', 'utf-16be'].includes(encoding)) throw new Error('不支持此编码。');
    if (path.extname(filename).toLowerCase() !== '.txt') throw new Error('请选择 TXT 文件。');
    const file = await fs.promises.open(filename, 'r');
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size > MAX_BYTES) throw new Error('每个 TXT 文件最多 32 MB。');
      const data = Buffer.alloc(stat.size + 1);
      let size = 0;
      while (size < data.length) {
        const { bytesRead } = await file.read(data, size, data.length - size, size);
        if (!bytesRead) break;
        size += bytesRead;
      }
      if (size > MAX_BYTES || size > stat.size) throw new Error('文件在读取时发生变化，请重新导入。');
      let text;
      try { text = decodeTxt(data.subarray(0, size), encoding); }
      catch { throw new Error('无法识别文本编码，请在导入按钮旁选择文件的编码。'); }
      return this.add(path.basename(filename, path.extname(filename)), text);
    } finally { await file.close(); }
  }

  content(id) {
    const book = this.info(id);
    if (!this.cache.has(id)) {
      const data = JSON.parse(fs.readFileSync(path.join(this.contents, `${id}.json`), 'utf8'));
      this.cache.clear();
      this.cache.set(id, data);
    }
    return { book, ...this.cache.get(id) };
  }

  page(id, requested, count) {
    const { book, lines } = this.content(id);
    const start = bounded(requested, 0, lines.length - 1, book.line);
    return { start, lines: lines.slice(start, start + bounded(count, 4, 40, this.data.settings.pageSize)) };
  }

  record(id, line, open = false) {
    const b = this.info(id);
    const next = bounded(line, 0, b.total - 1, b.line);
    if (b.line !== next || open) {
      b.line = next;
      if (open) b.opened = Date.now();
      this.save();
    }
    return b;
  }

  remove(id) {
    this.info(id);
    this.data.books = this.data.books.filter(b => b.id !== id);
    this.save();
    this.cache.delete(id);
    fs.rmSync(path.join(this.contents, `${id}.json`), { force: true });
  }
}

module.exports = { Library, decodeTxt, splitLines, findChapters, normalizeSettings, schemes, ghostReading };
