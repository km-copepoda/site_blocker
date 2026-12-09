// ウェブストアにアップロードする zip を dist/site-blocker-<manifest のバージョン>.zip に作る。
// dist には最新のバージョンの zip だけを残す。
// 中身が同じなら同じバイト列になるよう、更新日時を固定し、ファイルを名前順に並べる。
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateRawSync } from 'node:zlib';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const INCLUDE = ['manifest.json', 'icons', 'src'];
const DIST = join(ROOT, 'dist');
const { version } = JSON.parse(readFileSync(join(ROOT, 'manifest.json'), 'utf8'));
const OUTPUT_NAME = `site-blocker-${version}.zip`;
const OUTPUT = join(DIST, OUTPUT_NAME);
// 1980-01-01 00:00。zip の日時の最小値。
const DOS_TIME = 0;
const DOS_DATE = (1 << 5) | 1;

function listFiles(path) {
  if (statSync(path).isFile()) return [path];
  return readdirSync(path).flatMap((name) => listFiles(join(path, name)));
}

function localHeader(name, data, compressed, crc) {
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(0x0800, 6); // ファイル名は UTF-8
  header.writeUInt16LE(8, 8); // deflate
  header.writeUInt16LE(DOS_TIME, 10);
  header.writeUInt16LE(DOS_DATE, 12);
  header.writeUInt32LE(crc, 14);
  header.writeUInt32LE(compressed.length, 18);
  header.writeUInt32LE(data.length, 22);
  header.writeUInt16LE(name.length, 26);
  return Buffer.concat([header, name]);
}

function centralHeader(name, data, compressed, crc, offset) {
  const header = Buffer.alloc(46);
  header.writeUInt32LE(0x02014b50, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(20, 6);
  header.writeUInt16LE(0x0800, 8);
  header.writeUInt16LE(8, 10);
  header.writeUInt16LE(DOS_TIME, 12);
  header.writeUInt16LE(DOS_DATE, 14);
  header.writeUInt32LE(crc, 16);
  header.writeUInt32LE(compressed.length, 20);
  header.writeUInt32LE(data.length, 24);
  header.writeUInt16LE(name.length, 28);
  header.writeUInt32LE(offset, 42);
  return Buffer.concat([header, name]);
}

function endOfCentralDirectory(count, size, offset) {
  const record = Buffer.alloc(22);
  record.writeUInt32LE(0x06054b50, 0);
  record.writeUInt16LE(count, 8);
  record.writeUInt16LE(count, 10);
  record.writeUInt32LE(size, 12);
  record.writeUInt32LE(offset, 16);
  return record;
}

const files = INCLUDE.flatMap((path) => listFiles(join(ROOT, path)))
  .map((path) => relative(ROOT, path).split(sep).join('/'))
  .sort();

const locals = [];
const centrals = [];
let offset = 0;
for (const path of files) {
  const name = Buffer.from(path, 'utf8');
  const data = readFileSync(join(ROOT, path));
  const compressed = deflateRawSync(data, { level: 9 });
  const crc = crc32(data);
  const local = Buffer.concat([localHeader(name, data, compressed, crc), compressed]);
  centrals.push(centralHeader(name, data, compressed, crc, offset));
  locals.push(local);
  offset += local.length;
}

const central = Buffer.concat(centrals);
mkdirSync(DIST, { recursive: true });
for (const name of readdirSync(DIST)) {
  if (/^site-blocker.*\.zip$/.test(name) && name !== OUTPUT_NAME) rmSync(join(DIST, name));
}
writeFileSync(OUTPUT, Buffer.concat([...locals, central, endOfCentralDirectory(files.length, central.length, offset)]));
console.log(`${relative(ROOT, OUTPUT)} に ${files.length} 個のファイルをまとめました。`);
