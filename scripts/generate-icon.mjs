import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

mkdirSync('assets', { recursive: true });

// CRC32 para chunks PNG
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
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

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq === 0 ? 0 : ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  return Math.hypot(px - cx, py - cy);
}

function roundedRectSDF(px, py, halfW, halfH, radius) {
  const qx = Math.abs(px) - halfW + radius;
  const qy = Math.abs(py) - halfH + radius;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
}

function renderIconPng(size) {
  const raw = Buffer.alloc(size * (size * 4 + 1));

  // Cores oficiais TaskHub: azul-tinta (#1D5B9B -> topo sutil #256BB3) e check papel (#FDFCF9)
  const bgTop = [37, 107, 179];
  const bgBot = [24, 79, 138];
  const fg = [253, 252, 249];

  const pad = size * 0.06;
  const half = size / 2 - pad;
  const radius = size * 0.22;

  // Checkmark em coordenadas normalizadas [0..1]
  const p1 = [size * 0.29, size * 0.52];
  const p2 = [size * 0.44, size * 0.67];
  const p3 = [size * 0.72, size * 0.35];
  const strokeRadius = size * 0.055;

  for (let y = 0; y < size; y++) {
    const rowOffset = y * (size * 4 + 1);
    raw[rowOffset] = 0; // filter None

    const ty = y / Math.max(1, size - 1);
    const br = bgTop[0] + (bgBot[0] - bgTop[0]) * ty;
    const bg = bgTop[1] + (bgBot[1] - bgTop[1]) * ty;
    const bb = bgTop[2] + (bgBot[2] - bgTop[2]) * ty;

    for (let x = 0; x < size; x++) {
      const cx = x + 0.5 - size / 2;
      const cy = y + 0.5 - size / 2;
      const sdf = roundedRectSDF(cx, cy, half, half, radius);

      const bgAlpha = Math.max(0, Math.min(1, 0.5 - sdf));
      const idx = rowOffset + 1 + x * 4;

      if (bgAlpha <= 0) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
        continue;
      }

      const d1 = distToSegment(x + 0.5, y + 0.5, p1[0], p1[1], p2[0], p2[1]);
      const d2 = distToSegment(x + 0.5, y + 0.5, p2[0], p2[1], p3[0], p3[1]);
      const dCheck = Math.min(d1, d2) - strokeRadius;
      const checkAlpha = Math.max(0, Math.min(1, 0.5 - dCheck));

      const r = Math.round(br * (1 - checkAlpha) + fg[0] * checkAlpha);
      const g = Math.round(bg * (1 - checkAlpha) + fg[1] * checkAlpha);
      const b = Math.round(bb * (1 - checkAlpha) + fg[2] * checkAlpha);

      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = Math.round(bgAlpha * 255);
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function buildIco(pngBuffers) {
  const count = pngBuffers.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type = ICO
  header.writeUInt16LE(count, 4);

  const entries = [];
  let offset = 6 + count * 16;

  for (const { size, data } of pngBuffers) {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size;
    entry[1] = size >= 256 ? 0 : size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4); // color planes
    entry.writeUInt16LE(32, 6); // bpp
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += data.length;
  }

  return Buffer.concat([header, ...entries, ...pngBuffers.map((p) => p.data)]);
}

const sizes = [16, 32, 48, 64, 128, 256];
const rendered = sizes.map((size) => ({ size, data: renderIconPng(size) }));

const png256 = rendered.find((r) => r.size === 256).data;
writeFileSync('assets/icon.png', png256);
writeFileSync('assets/icon.ico', buildIco(rendered));
console.log('[generate-icon] assets/icon.png e assets/icon.ico gerados com sucesso.');
