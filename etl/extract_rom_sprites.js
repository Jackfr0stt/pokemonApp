#!/usr/bin/env node
/**
 * Fill the gaps in assets/sprites/static with the game's own pictures: species
 * that have none, and forms that would otherwise show another form's picture.
 * Existing files are never replaced.
 *
 * Usage: node etl/extract_rom_sprites.js "/path/to/RadicalRed4.1.gba"
 *        python3 etl/gen_sprite_map.py
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const Module = require('module');
const ts = require('typescript');

const ROOT = path.join(__dirname, '..');
const OUT  = path.join(ROOT, 'assets', 'sprites', 'static');

const romPath = process.argv[2];
if (!romPath) { console.error('Usage: node etl/extract_rom_sprites.js <rom.gba>'); process.exit(1); }
const rom = fs.readFileSync(romPath);
const pointer = off => rom.readUInt32LE(off) - 0x08000000;
if (pointer(0x144) !== 0x14042cc) { console.error('This is not a Radical Red 4.1 ROM.'); process.exit(1); }
const FRONT_PICS = pointer(0x128), PALETTES = pointer(0x130);   // 8 bytes per species, pointer first

// ─── What the app would show today ────────────────────────────────────────────

Module._extensions['.png'] = (m, file) => { m.exports = path.basename(file, '.png'); };
Module._extensions['.ts'] = (m, file) => m._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'),
  { compilerOptions: { module: 'CommonJS', target: 'ES2022' } }).outputText, file);
const { resolveSprite, toSlug } = require('../lib/spriteResolver.ts');
const { species } = require('../lib/data/rr-ids.json');

const shownBy = new Map();   // picture → species names using it
const idOf    = new Map();
for (const [id, row] of Object.entries(species)) {
  if (!row || idOf.has(row[0])) continue;
  idOf.set(row[0], Number(id));
  const picture = resolveSprite(row[0]);
  if (picture) shownBy.set(picture, [...(shownBy.get(picture) ?? []), row[0]]);
}
const wanted = [...idOf.keys()].filter(name => {
  const picture = resolveSprite(name);
  if (!picture) return true;
  return shownBy.get(picture).length > 1 && toSlug(name) !== picture && !name.startsWith('Silvally-');
});

// ─── ROM picture → PNG ────────────────────────────────────────────────────────

function unpack(off) {   // the GBA's LZ77
  if (rom[off] !== 0x10) return null;
  const size = rom.readUIntLE(off + 1, 3), out = Buffer.alloc(size);
  let at = off + 4, n = 0;
  while (n < size) {
    const flags = rom[at++];
    for (let bit = 7; bit >= 0 && n < size; bit--) {
      if (!(flags >> bit & 1)) { out[n++] = rom[at++]; continue; }
      const length = (rom[at] >> 4) + 3, back = ((rom[at] & 15) << 8 | rom[at + 1]) + 1;
      at += 2;
      for (let i = 0; i < length && n < size; i++, n++) out[n] = out[n - back];
    }
  }
  return out;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length); body.copy(out, 4); out.writeUInt32BE(zlib.crc32(body), body.length + 4);
  return out;
}

const SIZE = 96, PIC = 64, LEFT = (SIZE - PIC) / 2, TOP = SIZE - PIC - 8;   // same canvas as the other sprites
function png(tiles, palette) {
  const rows = Buffer.alloc((SIZE + 1) * SIZE);   // colour 0 is transparent
  for (let y = 0; y < PIC; y++) for (let x = 0; x < PIC; x++) {
    const byte = tiles[((y >> 3) * 8 + (x >> 3)) * 32 + (y & 7) * 4 + ((x & 7) >> 1)];
    rows[(y + TOP) * (SIZE + 1) + 1 + x + LEFT] = x & 1 ? byte >> 4 : byte & 15;
  }
  const colours = Buffer.alloc(48);
  for (let i = 0; i < 16; i++) for (let c = 0; c < 3; c++) {
    const five = palette.readUInt16LE(i * 2) >> (c * 5) & 31;
    colours[i * 3 + c] = five << 3 | five >> 2;
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(SIZE, 0); header.writeUInt32BE(SIZE, 4); header.set([8, 3, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', header), chunk('PLTE', colours),
    chunk('tRNS', Buffer.from([0])), chunk('IDAT', zlib.deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

let written = 0;
const failed = [];
for (const name of wanted) {
  const id = idOf.get(name), file = path.join(OUT, `${toSlug(name)}.png`);
  if (fs.existsSync(file)) continue;
  const tiles = unpack(pointer(FRONT_PICS + id * 8)), palette = unpack(pointer(PALETTES + id * 8));
  if (!tiles || tiles.length < PIC * PIC / 2 || !palette || palette.length < 32) { failed.push(name); continue; }
  fs.writeFileSync(file, png(tiles, palette));
  written++;
}
console.log(`${written} pictures written${failed.length ? `, no picture in the ROM for: ${failed.join(', ')}` : ''}`);
