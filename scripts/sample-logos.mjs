// Draws the fictional sample logos of the browser variant into public/sample-logos/.
// Run with `node scripts/sample-logos.mjs`; the PNG files are committed, this only regenerates them.
import fs from 'node:fs';
import zlib from 'node:zlib';

// Tiny PNG encoder (8-bit RGB, no dependencies).
const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

class Canvas {
  constructor(w, h, bg) {
    this.w = w;
    this.h = h;
    this.px = Buffer.alloc(w * h * 3);
    this.rect(0, 0, w, h, bg);
  }
  set(x, y, c) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const [r, g, b] = hex(c);
    const i = (y * this.w + x) * 3;
    this.px[i] = r;
    this.px[i + 1] = g;
    this.px[i + 2] = b;
  }
  rect(x, y, w, h, c) {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.set(i, j, c);
  }
  circle(cx, cy, r, c) {
    for (let j = -r; j <= r; j++)
      for (let i = -r; i <= r; i++) if (i * i + j * j <= r * r) this.set(cx + i, cy + j, c);
  }
  tri(x0, x1, top, base, c) {
    const mid = (x0 + x1) / 2;
    for (let y = top; y <= base; y++) {
      const t = (y - top) / (base - top);
      for (let x = Math.round(mid - (mid - x0) * t); x <= Math.round(mid + (x1 - mid) * t); x++)
        this.set(x, y, c);
    }
  }
  text(str, x, y, s, c) {
    let cx = x;
    for (const ch of str) {
      const g = FONT[ch];
      g.forEach((row, j) =>
        [...row].forEach((p, i) => p === '#' && this.rect(cx + i * s, y + j * s, s, s, c)),
      );
      cx += 6 * s;
    }
  }
  png() {
    const raw = Buffer.alloc((this.w * 3 + 1) * this.h);
    for (let y = 0; y < this.h; y++)
      this.px.copy(raw, y * (this.w * 3 + 1) + 1, y * this.w * 3, (y + 1) * this.w * 3);
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(this.w, 0);
    ihdr.writeUInt32BE(this.h, 4);
    ihdr[8] = 8;
    ihdr[9] = 2;
    const buf = Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', ihdr),
      chunk('IDAT', zlib.deflateSync(raw)),
      chunk('IEND', Buffer.alloc(0)),
    ]);
    return buf;
  }
}

const FONT = {
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  2: ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  4: ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
};

// Logos are drawn tiny on purpose: real directory logos are often 32-64 px, off-centre, on white.
function makeLogos() {
  const L = {};
  let c = new Canvas(48, 48, '#111111');
  c.circle(24, 24, 17, '#d6202a');
  c.text('TR', 13, 17, 2, '#ffffff');
  L.rock = c.png();

  c = new Canvas(40, 40, '#ffffff');
  for (let x = 0; x < 40; x++)
    for (let k = 0; k < 3; k++) {
      const y = Math.round(10 + k * 7 + 2.5 * Math.sin(x / 4 + k));
      c.rect(x, y, 1, 3, '#e8509b');
    }
  c.text('POP', 20, 33, 1, '#2348c9');
  L.pop = c.png();

  c = new Canvas(64, 32, '#2f7d3a');
  c.tri(4, 34, 8, 27, '#ffffff');
  c.tri(24, 58, 4, 27, '#e8f2e9');
  c.text('AR', 44, 24, 1, '#ffffff');
  L.alpen = c.png();

  c = new Canvas(32, 32, '#c4161c');
  c.text('24', 5, 9, 2, '#ffffff');
  L.news = c.png();

  c = new Canvas(48, 48, '#1a2342');
  c.text('K', 14, 10, 4, '#c9a24a');
  L.klassik = c.png();

  c = new Canvas(24, 24, '#2a0a3a');
  for (let y = 0; y < 24; y += 4)
    for (let x = (y / 4) % 2 ? 0 : 4; x < 24; x += 8) c.rect(x, y, 4, 4, '#d93bd1');
  c.rect(6, 6, 12, 12, '#0fd3e0');
  c.text('E', 9, 8, 1, '#2a0a3a');
  L.electro = c.png();

  c = new Canvas(48, 48, '#f2c230');
  c.text('RQ', 11, 17, 2, '#1f3f99');
  L.quito = c.png();

  c = new Canvas(40, 40, '#ffffff');
  c.rect(0, 0, 40, 1, '#cfcfcf');
  c.rect(0, 39, 40, 1, '#cfcfcf');
  c.rect(0, 0, 1, 40, '#cfcfcf');
  c.rect(39, 0, 1, 40, '#cfcfcf');
  c.text('EMB', 3, 4, 1, '#f07a1a');
  c.rect(3, 13, 17, 1, '#f07a1a');
  L.bogota = c.png();
  return L;
}

const FILES = {
  s1: 'pop',
  s2: 'rock',
  s3: 'alpen',
  s5: 'news',
  s6: 'klassik',
  s7: 'electro',
  s9: 'quito',
  s10: 'bogota',
};

const out = new URL('../public/sample-logos/', import.meta.url);
fs.mkdirSync(out, { recursive: true });
const logos = makeLogos();
for (const [id, name] of Object.entries(FILES)) {
  fs.writeFileSync(new URL(`${id}.png`, out), logos[name]);
}
console.log(`public/sample-logos: ${Object.keys(FILES).length} files written`);
