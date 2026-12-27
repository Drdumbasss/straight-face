// scripts/make-zip.mjs — builds a clean zip of the project to send to a tester.
// The file list comes from git, so everything in .gitignore (the .env file with your API key, node_modules,
// dist) is left out. Nothing is installed: Node's own zlib writes the zip.
//   npm run make-zip                  everything git would publish, speech model included: a zip of about 48 MB in this folder
//   npm run make-zip -- --with-model  also packs models/ when git ignores that folder, so the tester's first live start needs no download
//   npm run make-zip -- --out D:\somewhere\name.zip
//   npm run make-zip -- --check       writes nothing: only checks that no key would be published (use before git push)
// The check also reads the owner's notes (SUBMISSION.md and the like): they are not packed, but their text gets pasted into a public post.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const withModel = args.includes('--with-model');
const checkOnly = args.includes('--check');
const outArg = args.includes('--out') ? args[args.indexOf('--out') + 1] : null;
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
// default: inside the project folder. Zips are in .gitignore and are never packed, so it cannot be committed or zipped into itself
const OUT = path.resolve(outArg || path.join(ROOT, `${pkg.name}-src.zip`));
const TOP = `${pkg.name}/`; // folder name inside the zip
const fail = (msg) => { console.error(`make-zip: STOPPED, no zip written. ${msg}`); process.exit(1); };
const abs = (rel) => path.join(ROOT, rel);

// 1. the list: tracked files plus new files that are not ignored = exactly what "git add ." would publish
let list;
try {
  list = execFileSync('git', ['-C', ROOT, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' })
    .split('\0').filter(Boolean);
} catch { fail('git is needed to make the file list (is this folder a git repository?).'); }
if (withModel) {
  if (!fs.existsSync(abs('models'))) fail('--with-model: there is no models/ folder yet. Run "npm run voice-model" first.');
  const walk = (dir) => fs.readdirSync(abs(dir), { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
  list.push(...walk('models'));
}
list = [...new Set(list)].filter((f) => !/\.zip$/i.test(f) && path.resolve(abs(f)) !== OUT && fs.existsSync(abs(f))).sort();
if (!list.length) fail('the file list is empty.');
if (list.length > 65535) fail('too many files for a simple zip.');

// 2. guard: no secret file by name (.env.example is the empty template and is fine)
const secretName = (f) => { const b = path.posix.basename(f); return (b === '.env' || b.startsWith('.env.')) && b !== '.env.example'; };
const bad = list.filter(secretName);
if (bad.length) fail(`these files must not be shared: ${bad.join(', ')}. Add them to .gitignore (and run "git rm --cached <file>" if git already tracks them).`);

// 3. guard: no secret by value. Read the real .env (never printed) and make sure no key from it is inside any file.
// Only names that look secret (KEY, TOKEN, SECRET, PASS) count, with the same "is this a real key" rule as main.cjs.
const secrets = [];
try {
  for (const line of fs.readFileSync(abs('.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/);
    const v = m ? m[2].replace(/^["']|["']$/g, '') : '';
    if (m && /key|token|secret|pass/i.test(m[1]) && v.length > 10 && !/your[_-]?key|xxxx/i.test(v)) secrets.push(Buffer.from(v));
  }
} catch { /* no .env on this computer: nothing to look for */ }
let rawTotal = 0;
for (const rel of list) {
  const data = fs.readFileSync(abs(rel));
  rawTotal += data.length;
  if (secrets.some((s) => data.includes(s))) fail(`a value from your .env file (a key) is written inside ${rel}. Remove it from that file first.`);
}
if (rawTotal > 0xf0000000) fail('over 4 GB: too big for a simple zip.');
// The owner's notes are not in the list, but their text is published by hand (the post is pasted from SUBMISSION.md): look there too.
for (const rel of ['SUBMISSION.md', 'VIDEO-SCRIPT.md', 'TODO-FOR-YOU.md']) {
  if (list.includes(rel) || !fs.existsSync(abs(rel))) continue;
  if (secrets.some((s) => fs.readFileSync(abs(rel)).includes(s))) fail(`a value from your .env file (a key) is written inside ${rel}. Remove it from that file before you paste or share its text.`);
}
const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;
const keyLine = `.env is NOT in the list${secrets.length ? ', and no file contains a value from it' : ' (no real key in a .env file on this computer to look for)'}.`;
if (checkOnly) { console.log(`OK to share: ${list.length} files, ${mb(rawTotal)}. ${keyLine}`); process.exit(0); }

// 4. write the zip (deflate, UTF-8 names). Written under a .part name first, renamed when complete.
const dosTime = (d) => ({
  time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
  date: (Math.max(0, d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
});
const tmp = `${OUT}.part`;
fs.mkdirSync(path.dirname(OUT), { recursive: true });
const fd = fs.openSync(tmp, 'w');
const central = [];
let offset = 0;
for (const rel of list) {
  const data = fs.readFileSync(abs(rel));
  const packed = zlib.deflateRawSync(data, { level: 9 });
  const store = packed.length >= data.length; // already compressed (png, onnx): keep as is
  const body = store ? data : packed;
  const name = Buffer.from(TOP + rel.replace(/\\/g, '/'), 'utf8');
  const { time, date } = dosTime(fs.statSync(abs(rel)).mtime);
  const crc = zlib.crc32(data);
  const head = Buffer.alloc(30);
  head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(store ? 0 : 8, 8);
  head.writeUInt16LE(time, 10); head.writeUInt16LE(date, 12); head.writeUInt32LE(crc, 14);
  head.writeUInt32LE(body.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(name.length, 26);
  const cen = Buffer.alloc(46);
  cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(0x0800, 8); cen.writeUInt16LE(store ? 0 : 8, 10);
  cen.writeUInt16LE(time, 12); cen.writeUInt16LE(date, 14); cen.writeUInt32LE(crc, 16);
  cen.writeUInt32LE(body.length, 20); cen.writeUInt32LE(data.length, 24); cen.writeUInt16LE(name.length, 28);
  cen.writeUInt32LE(offset, 42); // extra field, comment, disk number and attributes stay 0
  central.push(cen, name);
  for (const part of [head, name, body]) { fs.writeSync(fd, part); offset += part.length; }
}
const dir = Buffer.concat(central);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(list.length, 8); end.writeUInt16LE(list.length, 10);
end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
fs.writeSync(fd, dir); fs.writeSync(fd, end); fs.closeSync(fd);
fs.rmSync(OUT, { force: true });
fs.renameSync(tmp, OUT);

console.log(`Wrote ${OUT}`);
console.log(`  ${list.length} files, ${mb(rawTotal)} unpacked, ${mb(fs.statSync(OUT).size)} zipped${withModel ? ', voice model included' : ''}`);
console.log(`  ${keyLine}`);
console.log('  The tester needs Node.js 22.12 or newer, then: npm install, npm start. Live mode needs their own free Presage key in a new .env file.');
