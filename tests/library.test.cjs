const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Library, decodeTxt, splitLines, findChapters, normalizeSettings } = require('../src/library.cjs');

test('decodes UTF-8, GBK and both UTF-16 BOMs; preserves indentation', () => {
  assert.equal(decodeTxt(Buffer.from([0xd6, 0xd0, 0xce, 0xc4])), '中文');
  assert.equal(decodeTxt(Buffer.from([0xff, 0xfe, 0x2d, 0x4e, 0x87, 0x65])), '中文');
  assert.equal(decodeTxt(Buffer.from([0xfe, 0xff, 0x4e, 0x2d, 0x65, 0x87])), '中文');
  assert.deepEqual(splitLines(decodeTxt(Buffer.from('\ufeff第一章\r\n   \r\n  中文\r下一行'))), ['第一章', '  中文', '下一行']);
  assert.throws(() => splitLines('a\u0000b'), /编码/);
});

test('matches real headings and uses zero-based indices', () => {
  assert.deepEqual(findChapters(['她看完了第二章。', '第十二章：灯下', '第１回 故事', '2、接续', 'Chapter IV', '尾声']), [
    { line:1, title:'第十二章：灯下' }, { line:2, title:'第１回 故事' }, { line:3, title:'2、接续' }, { line:4, title:'Chapter IV' }, { line:5, title:'尾声' },
  ]);
});

test('remembers the selected TXT directory across restarts, cancellation and missing folders', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'youling-import-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, '本地 书库');
  fs.mkdirSync(dir);
  const library = new Library(root);
  assert.equal(await library.importDirectory(), undefined);
  library.rememberImport([path.join(dir, '甲.txt'), path.join(dir, '乙.txt')]);
  library.rememberImport([]);
  const reopened = new Library(root);
  assert.equal(await reopened.importDirectory(), dir);
  fs.rmdirSync(dir);
  assert.equal(await reopened.importDirectory(), undefined);
});

test('imports, deduplicates, reopens progress, and removes only the local copy', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'youling-library-'));
  const input = path.join(root, '测试书.txt');
  fs.writeFileSync(input, '第一章 灯下\r\n第一段\r\n\r\n第二段\r\n第二章 夜读\r\n结束');
  let library = new Library(path.join(root, 'profile'));
  assert.equal(library.data.settings.readerLayout, 'text');
  assert.equal(library.data.settings.backgroundOpacity, 0);
  assert.equal(library.data.settings.showMode, 'doubleclick');
  const { book, duplicate } = await library.importTxt(input, 'auto');
  assert.equal(duplicate, false);
  assert.equal(book.title, '测试书');
  assert.equal((await library.importTxt(input, 'auto')).duplicate, true);
  assert.equal(library.list().length, 1);
  assert.deepEqual(library.page(book.id, 3, 8).lines, ['第二章 夜读', '结束']);
  library.record(book.id, 3, true);
  delete library.data.settings.readerLayout;
  library.data.settings.showMode = 'always';
  library.save();
  library = new Library(path.join(root, 'profile'));
  assert.equal(library.list()[0].line, 3);
  assert.equal(library.data.settings.readerLayout, 'panel');
  assert.equal(library.data.settings.showMode, 'always');
  assert.throws(() => library.content('../library'), /找不到/);
  library.remove(book.id);
  assert.equal(library.list().length, 0);
  assert.equal(fs.existsSync(input), true);
  assert.deepEqual(fs.readdirSync(library.contents), []);
  fs.unlinkSync(input); fs.unlinkSync(library.file); fs.rmdirSync(library.contents); fs.rmdirSync(library.root); fs.rmdirSync(root);
});

test('keeps exact overlay metrics across saves and preserves custom presets', () => {
  const defaults = normalizeSettings();
  assert.equal(defaults.fontSize * defaults.lineHeight / 100, 19);
  assert.equal(Math.round(defaults.textOpacity * 255 / 100), 136);
  assert.equal(defaults.foreground, '#000000');
  assert.deepEqual(normalizeSettings(defaults), defaults);
  const custom = normalizeSettings({ ...defaults, fontSize: 15, lineHeight: 130, textOpacity: 64 });
  assert.equal(custom.fontSize, 15);
  assert.equal(custom.lineHeight, 130);
  assert.equal(custom.textOpacity, 64);
});

test('old global arrows are discarded while custom hide and quit bindings survive', () => {
  const keys = { boss: '`', quit: 'Ctrl+`' };
  const migrated = normalizeSettings({ globalKeys: true, shortcuts: {
    ...keys, previous: 'Left', next: 'Right', up: 'Up', down: 'Down',
  } });
  assert.equal(migrated.globalKeys, true);
  assert.deepEqual(migrated.shortcuts, keys);
  assert.deepEqual(normalizeSettings(migrated).shortcuts, keys);
  assert.deepEqual(normalizeSettings({ shortcuts: { boss: 'Down', quit: 'Ctrl+Left' } }).shortcuts, { boss: '', quit: '' });
});

test('normalizes persisted settings and rejects invalid colors or sizing', () => {
  const result = normalizeSettings({ theme: 'paper', fontSize: 500, opacity: 0, background: 'url(https://example.invalid)', globalKeys: true, shortcuts: { boss: 'Ctrl+F10', quit: '' } });
  assert.equal(result.fontSize, 42); assert.equal(result.opacity, 20); assert.equal(result.background, '#252621');
  assert.equal(result.shortcuts.boss, 'Ctrl+F10'); assert.equal(result.shortcuts.quit, '');
  assert.equal(result.globalKeys, true);
});
