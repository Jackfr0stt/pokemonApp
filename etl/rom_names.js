// Shared by the scripts that read names out of a ROM and match them to the calculator's.

const CHARS = { 0: ' ', 0x1b: 'é', 0xab: '!', 0xac: '?', 0xad: '.', 0xae: '-', 0xb3: "'", 0xb4: "'", 0xb5: '♂', 0xb6: '♀', 0xb8: ',', 0xf0: ':' };
for (let i = 0; i < 10; i++) CHARS[0xa1 + i] = String(i);
for (let i = 0; i < 26; i++) { CHARS[0xbb + i] = String.fromCharCode(65 + i); CHARS[0xd5 + i] = String.fromCharCode(97 + i); }

/** A string in the games' own character set. */
function text(rom, off, len) {
  let out = '';
  for (let i = 0; i < len && rom[off + i] !== 0xff; i++) out += CHARS[rom[off + i]] ?? '~';
  return out.trim();
}

const key = s => s.toLowerCase().normalize('NFD').replace(/♀/g, 'f').replace(/♂/g, 'm').replace(/[^a-z0-9]/g, '');

// The ROM squeezes long names ("SlithrWing"), so also accept dropped letters.
function isSqueezed(short, long) {
  if (short.length < 7 || short.slice(0, 2) !== long.slice(0, 2) || short.length / long.length < 0.55) return false;
  let i = 0;
  for (const c of long) if (c === short[i]) i++;
  return i === short.length;
}

function matcher(names, aliases = {}) {
  const byKey = new Map();
  for (const n of names) if (!byKey.has(key(n))) byKey.set(key(n), n);
  return raw => {
    if (aliases[raw]) return aliases[raw];
    const k = key(raw);
    if (byKey.has(k)) return byKey.get(k);
    const hits = [...byKey].filter(([full]) => isSqueezed(k, full)).map(([, n]) => n);
    return hits.length === 1 ? hits[0] : null;
  };
}

module.exports = { text, key, isSqueezed, matcher };
