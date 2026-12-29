#!/usr/bin/env node
/**
 * Build lib/data/rr-ids.json: the numeric IDs Radical Red 4.1 uses in memory,
 * mapped to the names the calculator uses. Beyond names and IDs, it only holds
 * the numbers the calculator lacks or has wrong.
 *
 * Usage: node etl/build_rr_ids.js "/path/to/RadicalRed4.1.gba"
 */
const fs = require('fs');
const path = require('path');
const { Generations } = require('@smogon/calc');

const ROOT = path.join(__dirname, '..');
const OUT  = path.join(ROOT, 'lib', 'data', 'rr-ids.json');
const overrides = require('../lib/calc/radical-red-overrides.json');
const fangameStones = require('../lib/calc/fangame-mega-stones.json');
const gens = [Generations.get(8), Generations.get(9)];

const romPath = process.argv[2];
if (!romPath) { console.error('Usage: node etl/build_rr_ids.js <rom.gba>'); process.exit(1); }
const rom = fs.readFileSync(romPath);

// ─── ROM tables ───────────────────────────────────────────────────────────────

const SPECIES_COUNT = 1376, MOVE_COUNT = 836, ITEM_COUNT = 749, ABILITY_COUNT = 256;
const pointer = off => rom.readUInt32LE(off) - 0x08000000;
if (pointer(0x144) !== 0x14042cc) { console.error('This is not a Radical Red 4.1 ROM.'); process.exit(1); }

const SPECIES_NAMES = pointer(0x144), BASE_STATS = pointer(0x1bc);
const ABILITY_NAMES = pointer(0x1c0), ITEMS = pointer(0x1c8), MOVE_NAMES = 0x10eeedc;

const CHARS = { 0: ' ', 0x1b: 'é', 0xab: '!', 0xac: '?', 0xad: '.', 0xae: '-', 0xb3: "'", 0xb4: "'", 0xb5: '♂', 0xb6: '♀', 0xb8: ',', 0xf0: ':' };
for (let i = 0; i < 10; i++) CHARS[0xa1 + i] = String(i);
for (let i = 0; i < 26; i++) { CHARS[0xbb + i] = String.fromCharCode(65 + i); CHARS[0xd5 + i] = String.fromCharCode(97 + i); }

function text(off, len) {
  let out = '';
  for (let i = 0; i < len && rom[off + i] !== 0xff; i++) out += CHARS[rom[off + i]] ?? '~';
  return out.trim();
}

// ─── Name matching ────────────────────────────────────────────────────────────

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

const all = kind => gens.flatMap(g => [...g[kind]].map(x => x.name));
const unresolved = {};
function resolveTable(label, raws, match, fallback) {
  unresolved[label] = [];
  return raws.map((raw, id) => {
    if (id === 0 || !raw || /^[?-]+$/.test(raw) || raw === 'Placeholder') return '';
    const hit = match(raw);
    if (hit) return hit;
    unresolved[label].push(`${id}:${raw}`);
    return fallback(raw);
  });
}
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));

const moves = resolveTable('moves',
  range(MOVE_COUNT, i => text(MOVE_NAMES + 17 * i, 17)),
  matcher([...Object.keys(overrides.moves), ...all('moves')],
    { 'Soupercell Slam': 'Supercell Slam', 'Disarm Cry': 'Disarming Voice' }),
  raw => raw);
// Items the calculator does not know have no effect on damage, so they become "no item".
const items = resolveTable('items',
  range(ITEM_COUNT, i => text(ITEMS + 44 * i, 14)),
  matcher([...all('items'), ...Object.keys(fangameStones)], { 'Leek Stick': 'Leek' }), () => '');
const abilities = resolveTable('abilities',
  range(ABILITY_COUNT, i => text(ABILITY_NAMES + 17 * i, 17)),
  matcher([...Object.keys(overrides.abilities), ...all('abilities')], { 'Neutralize Gas': 'Neutralizing Gas' }), raw => raw);

// ─── Moves the calculator lacks or has different numbers for ──────────────────

const MOVE_DATA = pointer(0x1cc);
const MOVE_TYPES = { 0: 'Normal', 1: 'Fighting', 2: 'Flying', 3: 'Poison', 4: 'Ground', 5: 'Rock', 6: 'Bug', 7: 'Ghost', 8: 'Steel', 10: 'Fire', 11: 'Water', 12: 'Grass', 13: 'Electric', 14: 'Psychic', 15: 'Ice', 16: 'Dragon', 17: 'Dark', 23: 'Fairy' };
const CATEGORIES = ['Physical', 'Special', 'Status'];
const moveData = {};   // name: [type, power, category]; power 0 when the game works it out
moves.forEach((name, id) => {
  const at = MOVE_DATA + 12 * id, type = MOVE_TYPES[rom[at + 2]], category = CATEGORIES[rom[at + 10]];
  if (!name || !type) return;
  const power = rom[at + 1] > 1 ? rom[at + 1] : 0;
  const known = [...gens[0].moves].find(m => key(m.name) === key(name));
  const own   = overrides.moves[name] ?? {};
  const same  = known && (own.type ?? known.type) === type && (!power || (own.basePower ?? known.basePower) === power || (own.basePower ?? known.basePower) <= 1);
  if (!same && (!known || category !== 'Status')) moveData[name] = [type, power, category];
});

// ─── Randomized and restricted-mode abilities ─────────────────────────────────

// Each list is a count followed by ability IDs. The first is for restricted modes.
const abilityList = off => [...rom.subarray(off + 1, off + 1 + rom[off])];
const randomAbilities = { restricted: abilityList(0x1162e06), normal: abilityList(0x1162ed6) };

// Restricted modes swap these abilities on the player's own Pokémon (code at
// 0x09079584): [replacement, { species ID: its own replacement }].
const restrictedSwaps = {
  2: [88], 3: [102, { 891: 240, 1320: 3, 1321: 3 }], 36: [28],
  45: [95, { 248: 22, 889: 22, 579: 100 }], 70: [92], 90: [115], 109: [86],
  111: [171], 118: [192], 134: [235, { 1104: 22 }], 142: [29], 143: [29],
  153: [195], 154: [229], 157: [192], 172: [192], 173: [39], 176: [30, { 981: 176 }],
  181: [226], 182: [235, { 1104: 22 }], 183: [226], 184: [221], 191: [51, { 308: 191 }],
  197: [7], 202: [158], 207: [192], 212: [88], 213: [92], 247: [95], 252: [18],
};

// ─── Species: pick the form whose stats and types are closest to the ROM's ────

const STATS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
const TYPES = { 0: 'Normal', 1: 'Fighting', 2: 'Flying', 3: 'Poison', 4: 'Ground', 5: 'Rock', 6: 'Bug', 7: 'Ghost', 8: 'Steel', 10: 'Fire', 11: 'Water', 12: 'Grass', 13: 'Electric', 14: 'Psychic', 15: 'Ice', 16: 'Dragon', 17: 'Dark', 23: 'Fairy' };
const typeKey = types => [...new Set(types)].sort().join();

// Match forms against the standard dex. The overrides only add fangame-only
// species, because several of their entries hold another form's stats.
const candidates = new Map();
for (const g of gens) for (const s of g.species) {
  if (/-(Gmax|Totem|Eternamax)/.test(s.name) || candidates.has(s.name)) continue;
  candidates.set(s.name, { name: s.name, stats: { ...s.baseStats }, types: [...s.types] });
}
for (const [name, ov] of Object.entries(overrides.species)) {
  if (!candidates.has(name) && !/-Gmax/.test(name)) candidates.set(name, { name, stats: { ...ov.baseStats }, types: ov.types ?? [] });
}

// What the calculator would use for a species: dex data patched by the overrides.
function calculatorData(name) {
  const c = candidates.get(name), ov = overrides.species[name];
  return { stats: { ...c?.stats, ...ov?.baseStats }, types: ov?.types ?? c?.types ?? [] };
}

const SPECIES_ALIASES = { 'Gouge Fire': 'gougingfire' };
const seen = new Set(), loose = [];
let corrected = 0;
unresolved.species = [];
const species = {};
for (let id = 1; id < SPECIES_COUNT; id++) {
  const b = rom.subarray(BASE_STATS + 28 * id, BASE_STATS + 28 * (id + 1));
  const raw = text(SPECIES_NAMES + 11 * id, 11);
  if (!b[0] || !raw || raw.startsWith('?')) continue;
  const stats = { hp: b[0], atk: b[1], def: b[2], spa: b[4], spd: b[5], spe: b[3] };
  const types = [...new Set([TYPES[b[6]], TYPES[b[7]]])];
  const k = SPECIES_ALIASES[raw] ?? (raw.startsWith('UNOWN') ? 'unown' : key(raw));

  const base = c => key(c.name.split('-')[0]);
  let pool = [...candidates.values()].filter(c => key(c.name) === k || base(c) === k);
  if (!pool.length) pool = [...candidates.values()].filter(c => key(c.name).startsWith(k) || isSqueezed(k, base(c)) || isSqueezed(k, key(c.name)));

  const scored = pool.map(c => ({
    name: c.name,
    score: STATS.reduce((sum, s) => sum + Math.abs((c.stats[s] ?? 0) - stats[s]), 0) + (typeKey(c.types) === typeKey(types) ? 0 : 40),
  })).sort((x, y) => x.score - y.score || x.name.length - y.name.length);

  // The first ID with a given name is always the ordinary form.
  const ordinary = !seen.has(k) && scored.find(c => key(c.name) === k);
  seen.add(k);
  const pick = ordinary || scored[0];
  if (!pick) unresolved.species.push(`${id}:${raw}`);
  else if (pick.score > 0) loose.push(`${id}:${raw}[${types}] -> ${pick.name} (${pick.score})` + (scored[1] ? `; best ${scored[0].name} (${scored[0].score})` : ''));

  // [name, growth rate, abilities, ROM stats, ROM types]. The last two are only
  // present where the calculator's own data disagrees with the ROM.
  const name = pick?.name ?? raw;
  const app = calculatorData(name);
  const row = [name, b[19], [b[22], b[23], b[26]]];
  const wrongStats = STATS.some(s => app.stats[s] !== stats[s]);
  const wrongTypes = typeKey(app.types) !== typeKey(types);
  if (wrongStats || wrongTypes) {
    corrected++;
    row.push(wrongStats ? STATS.map(s => stats[s]) : null);
    if (wrongTypes) row.push(types);
  }
  species[id] = row;
}
console.log(`${corrected} species differ from the calculator's own stats or types`);
fs.writeFileSync(OUT, JSON.stringify({ game: 'radical-red-4.1', species, moves, moveData, items, abilities, randomAbilities, restrictedSwaps }));
console.log(`Wrote ${path.relative(ROOT, OUT)} (${fs.statSync(OUT).size} bytes): ${Object.keys(species).length} species, ${moves.filter(Boolean).length} moves`);
for (const [label, list] of Object.entries(unresolved)) console.log(`Unresolved ${label} (${list.length}): ${list.join(', ')}`);
if (process.argv.includes('--verbose')) console.log(`Inexact species (${loose.length}):\n  ${loose.join('\n  ')}`);
