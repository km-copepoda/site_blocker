import { mkdirSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';

const SIZES = [16, 32, 48, 128];
const SAMPLES = 4;
const BACKGROUND = [26, 115, 232];
const FOREGROUND = [255, 255, 255];
// ストアの推奨に合わせて、128pxで16px相当の余白を取る。
const MARGIN = 1 / 8;

function inRoundedSquare(x, y) {
  const radius = 0.16;
  const dx = Math.max(MARGIN + radius - x, x - (1 - MARGIN - radius), 0);
  const dy = Math.max(MARGIN + radius - y, y - (1 - MARGIN - radius), 0);
  return Math.hypot(dx, dy) <= radius;
}

function inNoEntryMark(x, y) {
  const distance = Math.hypot(x - 0.5, y - 0.5);
  const inRing = distance <= 0.27 && distance >= 0.19;
  const inSlash = Math.abs(x - y) / Math.SQRT2 <= 0.04 && distance <= 0.2;
  return inRing || inSlash;
}

function renderPixels(size) {
  const pixels = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let covered = 0;
      let mark = 0;
      for (let sy = 0; sy < SAMPLES; sy += 1) {
        for (let sx = 0; sx < SAMPLES; sx += 1) {
          const x = (px + (sx + 0.5) / SAMPLES) / size;
          const y = (py + (sy + 0.5) / SAMPLES) / size;
          if (!inRoundedSquare(x, y)) continue;
          covered += 1;
          if (inNoEntryMark(x, y)) mark += 1;
        }
      }
      const ratio = covered ? mark / covered : 0;
      const offset = (py * size + px) * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        pixels[offset + channel] = Math.round(
          BACKGROUND[channel] * (1 - ratio) + FOREGROUND[channel] * ratio,
        );
      }
      pixels[offset + 3] = Math.round((covered / SAMPLES ** 2) * 255);
    }
  }
  return pixels;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const length = Buffer.alloc(4);
  const checksum = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  checksum.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, checksum]);
}

function encodePng(size, pixels) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // ビット深度
  header[9] = 6; // RGBA

  const rows = [];
  for (let row = 0; row < size; row += 1) {
    const start = row * size * 4;
    rows.push(Buffer.from([0]), pixels.subarray(start, start + size * 4));
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const outputDir = new URL('../icons/', import.meta.url);
mkdirSync(outputDir, { recursive: true });
for (const size of SIZES) {
  writeFileSync(new URL(`icon${size}.png`, outputDir), encodePng(size, renderPixels(size)));
}
