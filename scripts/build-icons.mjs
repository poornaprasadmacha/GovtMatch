/**
 * Pure Node PNG generator for GovtMatch PWA icons (no native dependencies).
 * Renders a minimal #027F81 shield with a crisp white checkmark. Zero text.
 */
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '../public/assets/svg');

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function distPointToSeg(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const c1 = wx * vx + wy * vy;
  if (c1 <= 0) return Math.hypot(px - ax, py - ay);
  const c2 = vx * vx + vy * vy;
  if (c2 <= c1) return Math.hypot(px - bx, py - by);
  const b = c1 / c2;
  return Math.hypot(px - (ax + b * vx), py - (ay + b * vy));
}

function pointInShield(nx, ny) {
  // Shield in normalized [-1, 1] space (0, -0.82 top peak; 0, 0.85 bottom tip)
  const topY = -0.80 + 0.16 * Math.abs(nx) / 0.72;
  if (ny < topY || ny > 0.84) return false;
  let halfW = 0.72;
  if (ny > 0.05) {
    const t = (ny - 0.05) / 0.79;
    halfW = 0.72 * Math.sqrt(Math.max(0, 1 - t * t));
  }
  return Math.abs(nx) <= halfW;
}

function renderIcon(size, maskable = false) {
  const rgba = Buffer.alloc(size * size * 4);
  const scale = maskable ? 1.32 : 1.04;
  const strokeHalf = maskable ? 0.068 : 0.082;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Normalized coords
      const nx = ((x + 0.5) / size - 0.5) * 2 * scale;
      const ny = ((y + 0.5) / size - 0.5) * 2 * scale;

      // Default background
      let r = maskable ? 2 : 255;
      let g = maskable ? 127 : 255;
      let b = maskable ? 129 : 255;
      let a = maskable ? 255 : 0;

      const inShield = pointInShield(nx, ny);
      if (inShield && !maskable) {
        r = 2; g = 127; b = 129; a = 255; // #027F81 teal shield
      } else if (maskable) {
        // Subtle white inner shield outline? Keep solid teal with white inner shield border or crisp checkmark
        // User spec: minimal teal shield with white checkmark
        r = 2; g = 127; b = 129; a = 255;
      }

      // Checkmark segments in normalized coords
      const d1 = distPointToSeg(nx, ny, -0.34, 0.02, -0.08, 0.28);
      const d2 = distPointToSeg(nx, ny, -0.08, 0.28, 0.36, -0.22);
      const dCheck = Math.min(d1, d2);
      if (dCheck <= strokeHalf) {
        r = 255; g = 255; b = 255; a = 255;
      }

      // If non-maskable, round canvas subtly or keep transparent outside shield
      const idx = (y * size + x) * 4;
      rgba[idx] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
      rgba[idx + 3] = a;
    }
  }
  return encodePng(size, size, rgba);
}

fs.writeFileSync(path.join(OUT_DIR, 'icon-192.png'), renderIcon(192, false));
fs.writeFileSync(path.join(OUT_DIR, 'icon-512.png'), renderIcon(512, false));
fs.writeFileSync(path.join(OUT_DIR, 'icon-maskable-512.png'), renderIcon(512, true));
fs.writeFileSync(path.join(OUT_DIR, 'apple-touch-icon.png'), renderIcon(180, true));
console.log('Generated minimal teal shield PNG icons.');
