const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const pkg = require('../package.json');
if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('请在 Windows x64 上打包。');

const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'dist');
const runtime = path.dirname(require('electron'));
const nsis = process.env.NSISDIR || path.join(root, 'node_modules/.builder-nsis/nsis-bundle/windows');
const compiler = path.join(nsis, 'makensis.exe');
if (!fs.existsSync(compiler)) throw new Error('请设置 NSISDIR 指向 makensis.exe 所在目录。');
if (fs.readFileSync(path.join(runtime, 'version'), 'utf8').trim() !== pkg.devDependencies.electron)
  throw new Error('Electron 版本不匹配，请运行 npm ci。');
const product = 'YoulingReaderLocal';
const name = product + '-' + pkg.version + '-Setup-x64.exe';
const output = path.join(dist, name);
fs.mkdirSync(dist, { recursive: true });
const stage = fs.mkdtempSync(path.join(dist, '.setup-'));
const payload = path.join(stage, 'payload');
const appRoot = path.join(payload, 'resources', 'app');
fs.mkdirSync(appRoot, { recursive: true });

// Only ship runtime files, application sources and documentation.
for (const entry of fs.readdirSync(runtime)) {
  if (!/^(locales|LICENSE|version|[\w.-]+\.(dll|pak|bin|dat|json|html)|electron\.exe)$/.test(entry)) continue;
  fs.cpSync(path.join(runtime, entry), path.join(payload, entry === 'electron.exe' ? product + '.exe' : entry), { recursive: true });
}
fs.cpSync(path.join(root, 'src'), path.join(appRoot, 'src'), { recursive: true });
const { productName, version, main, description } = pkg;
fs.writeFileSync(path.join(appRoot, 'package.json'), JSON.stringify({ name: pkg.name, productName, version, main, description }, null, 2));
fs.copyFileSync(path.join(root, 'README.md'), path.join(payload, 'README.md'));

// Never recursively delete the installation directory on uninstall.
const files = [], dirs = [];
let size = 0;
for (const file of fs.readdirSync(payload, { recursive: true })) {
  const stat = fs.statSync(path.join(payload, file));
  if (stat.isDirectory()) dirs.push(file);
  else { files.push(file); size += Math.ceil(stat.size / 1024); }
}
const remove = [...files.map(file => 'Delete "$INSTDIR\\' + file + '"'),
  ...dirs.sort((a,b) => b.length - a.length).map(dir => 'RMDir "$INSTDIR\\' + dir + '"')];
fs.writeFileSync(path.join(stage, 'remove.nsh'), remove.join('\n'));
const args = ['/V3', '/INPUTCHARSET', 'UTF8', '/DVERSION=' + version, '/DSIZE=' + size,
  '/DSTAGE=' + stage, '/DOUTPUT=' + path.join(stage, name), path.join(__dirname, 'installer.nsi')];
const result = spawnSync(compiler, args, { stdio: 'inherit', windowsHide: true, env: { ...process.env, NSISDIR: nsis } });
if (result.error || result.status !== 0) throw result.error || new Error('安装程序构建失败。');
fs.renameSync(path.join(stage, name), output);
const digest = createHash('sha256').update(fs.readFileSync(output)).digest('hex');
fs.writeFileSync(output + '.sha256', digest + '  ' + name + '\n');
console.log(output, digest);
