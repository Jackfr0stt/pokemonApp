#!/usr/bin/env node
/**
 * Rebuild the "species" part of lib/calc/radical-red-overrides.json from the
 * Radical Red 4.1 ROM. Moves and abilities in that file are left as they are.
 *
 * Usage: node etl/build_rr_species_overrides.js "/path/to/RadicalRed4.1.gba" [--dry-run]
 *
 * Names come from lib/data/rr-ids.json, plus FORMS below for the IDs whose form
 * cannot be told from the stats. After running this, run etl/build_rr_ids.js
 * again: it stores ROM stats only where they differ from the overrides.
 */
const fs = require('fs');
const path = require('path');
const { Generations } = require('@smogon/calc');

const OUT = path.join(__dirname, '..', 'lib', 'calc', 'radical-red-overrides.json');
const overrides = require(OUT);
const ids = require('../lib/data/rr-ids.json');

const romPath = process.argv[2];
if (!romPath) { console.error('Usage: node etl/build_rr_species_overrides.js <rom.gba> [--dry-run]'); process.exit(1); }
const rom = fs.readFileSync(romPath);
if (rom.readUInt32LE(0x144) !== 0x094042cc) { console.error('This is not a Radical Red 4.1 ROM.'); process.exit(1); }
const BASE_STATS = rom.readUInt32LE(0x1bc) - 0x08000000;

const STATS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
// The ROM's type IDs. 9 is "???" and Fairy is 23, so the list has gaps.
const TYPES = { 0: 'Normal', 1: 'Fighting', 2: 'Flying', 3: 'Poison', 4: 'Ground', 5: 'Rock', 6: 'Bug', 7: 'Ghost', 8: 'Steel', 10: 'Fire', 11: 'Water', 12: 'Grass', 13: 'Electric', 14: 'Psychic', 15: 'Ice', 16: 'Dragon', 17: 'Dark', 23: 'Fairy' };

const FORMS = {
  736: 'Basculin-Blue-Striped', 751: 'Cherrim-Sunshine', 757: 'Keldeo-Resolute', 832: 'Meowstic-F',
  // The calculator's plain Pumpkaboo and Gourgeist are the average size, and its plain Minior is the core.
  818: 'Pumpkaboo-Small', 855: 'Pumpkaboo', 819: 'Gourgeist-Small', 858: 'Gourgeist',
  991: 'Minior-Meteor', 1065: 'Minior',
  1190: 'Cramorant-Gulping', 1191: 'Cramorant-Gorging', 1192: 'Toxtricity-Low-Key', 1203: 'Morpeko-Hangry',
  1209: 'Ponyta-Galar', 1210: 'Rapidash-Galar',
  // Names lib/calc/index.ts accepts and otherwise treats as another form.
  919: 'Dialga-Primal', 1085: 'Pikachu-Surfing', 1088: 'Pikachu-Libre',
  // Radical Red turns these Gigantamax forms into Mega Evolutions.
  1233: 'Butterfree-Mega', 1238: 'Kingler-Mega', 1241: 'Snorlax-Mega', 1248: 'Orbeetle-Mega',
  1252: 'Appletun-Mega', 1259: 'Alcremie-Mega', 1261: 'Duraludon-Mega',
};

// Same lookup order as lib/calc/index.ts: Gen 8, then Gen 9.
const dex = new Map();
for (const g of [8, 9]) for (const s of Generations.get(g).species) if (!dex.has(s.name)) dex.set(s.name, s);

const typeKey = types => [...types].sort().join('/');
const show = r => `${STATS.map(s => r.stats[s]).join('/')} ${r.types.join('/')}`;
const same = (a, b) => STATS.every(s => a.stats[s] === b.stats[s]) && typeKey(a.types) === typeKey(b.types);

const byName = new Map(), unmatched = [];
for (const id of Object.keys(ids.species).map(Number)) {
  const b = rom.subarray(BASE_STATS + 28 * id, BASE_STATS + 28 * (id + 1));
  const types = [...new Set([b[6], b[7]])].map(t => TYPES[t]);
  if (types.includes(undefined)) throw new Error(`Species ${id} has an unknown type (${b[6]}, ${b[7]})`);
  const abilities = [b[22], b[23], b[26]].map(a => ids.abilities[a]);
  const row = { id, types, abilities, stats: { hp: b[0], atk: b[1], def: b[2], spa: b[4], spd: b[5], spe: b[3] } };
  const name = FORMS[id] ?? ids.species[id][0];
  const first = byName.get(name);
  // The first ID with a name is the ordinary form; later ones are cosmetic, or forms with no name of their own.
  if (!first) byName.set(name, row);
  else if (!same(first, row)) unmatched.push(`${id}: a form of ${name}, ${show(row)}`);
}

const species = {};
for (const [name, row] of byName) {
  const base = dex.get(name);
  const changes = STATS.filter(s => base?.baseStats[s] !== row.stats[s]);
  if (!changes.length && typeKey(base.types) === typeKey(row.types)) continue;
  // Types are always written, so that an entry never depends on how the calculator fills in missing ones.
  const entry = species[name] = { types: row.types };
  if (changes.length) entry.baseStats = Object.fromEntries(changes.map(s => [s, row.stats[s]]));
  if (/-Mega/.test(name) && !base) {
    const [first, second, hidden] = row.abilities;
    entry.abilities = overrides.species[name]?.abilities ?? { 0: first, 1: second || first, H: hidden || first };
  }
}

// Entries for forms this ROM does not have are kept, except keys with a literal "\u", which no lookup can reach.
const dead = n => n.includes('\\u');
const kept = Object.keys(overrides.species).filter(n => !byName.has(n) && !dead(n));
for (const n of kept) species[n] = overrides.species[n];

const resolve = (all, name) => {
  const base = dex.get(name), ov = all[name];
  return { stats: { ...base?.baseStats, ...ov?.baseStats }, types: ov?.types ?? base?.types ?? [] };
};
const changed = [];
for (const name of new Set([...Object.keys(overrides.species), ...Object.keys(species)])) {
  const before = resolve(overrides.species, name), after = resolve(species, name);
  if (dead(name)) changed.push(`${name}: unreachable key removed`);
  else if (!overrides.species[name] && !dex.has(name)) changed.push(`${name}: added, ${show(after)}`);
  else if (!same(before, after)) changed.push(`${name}: ${show(before)} -> ${show(after)}`);
}

console.log(`${Object.keys(species).length} species overrides; ${changed.length} changed:\n  ${changed.join('\n  ')}`);
console.log(`ROM forms with no name in the calculator (${unmatched.length}):\n  ${unmatched.join('\n  ')}`);
console.log(`Kept, not in this ROM (${kept.length}): ${kept.join(', ')}`);
if (!process.argv.includes('--dry-run')) fs.writeFileSync(OUT, JSON.stringify({ ...overrides, species }));
