#!/usr/bin/env node
/**
 * Build lib/data/rr-hardcore.json: the teams trainers use in Hardcore Mode, for
 * the trainers in radical-red.json, and lib/data/rr-hardcore-only.json: the
 * trainers it leaves out (etl/rr-hardcore-only.js). Run etl/build_rr_trainers.js first.
 *
 * Usage: node etl/build_rr_hardcore.js "/path/to/RadicalRed4.1.gba"
 */
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

require.extensions['.ts'] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: { module: 'CommonJS', target: 'ES2022', esModuleInterop: true },
}).outputText, file);
const { getMegaForm, isMegaStone } = require('../lib/calc/index.ts');
const ids = require('../lib/data/rr-ids.json');
const trainers = require('../lib/data/rr-trainers.json');
const { locations } = require('../lib/data/radical-red.json');
const hardcoreOnly = require('./rr-hardcore-only.js');

const ROOT = path.join(__dirname, '..');
const OUT  = path.join(ROOT, 'lib', 'data', 'rr-hardcore.json');
const OUT_ONLY = path.join(ROOT, 'lib', 'data', 'rr-hardcore-only.json');

const romPath = process.argv[2];
if (!romPath) { console.error('Usage: node etl/build_rr_hardcore.js <rom.gba>'); process.exit(1); }
const rom = fs.readFileSync(romPath);
const u16 = off => rom.readUInt16LE(off), u32 = off => rom.readUInt32LE(off);
const ROM = 0x08000000;
if (u32(0x144) !== 0x094042cc) { console.error('This is not a Radical Red 4.1 ROM.'); process.exit(1); }

// While flag 0x1034 is set the game looks for a trainer in the first table, then
// in the second, which other modes use too (code at 0x0907b86c and 0x0907b6be)
const TABLES = [[0x112c9b4, 153], [0x11259dc, 40]];
const BASE_STATS = u32(0x1bc) - ROM;
const NATURES = [
  'Hardy','Lonely','Brave','Adamant','Naughty', 'Bold','Docile','Relaxed','Impish','Lax',
  'Timid','Hasty','Serious','Jolly','Naive', 'Modest','Mild','Quiet','Bashful','Rash',
  'Calm','Gentle','Sassy','Careful','Quirky',
];
// Levels that follow the player's highest one (code at 0x09076eb4 and 0x0907902e)
const SCALED = { 101: 'Lv Scale -2', 102: 'Lv Scale -1', 103: 'Lv Scale Max', 104: 'Lv Scale -3' };

const statsOf = id => {
  const [hp, atk, def, spe, spa, spd] = rom.subarray(BASE_STATS + 28 * id, BASE_STATS + 28 * id + 6);
  return { hp, atk, def, spa, spd, spe };
};
const idOf = name => Object.keys(ids.species).find(id => ids.species[id][0] === name);

function readMon(at) {
  const id = u16(at), [species, , slots, , types] = ids.species[id];
  const item = ids.items[u16(at + 14)] || null;
  const level = rom[at + 26];
  // 0 is the hidden ability, 1 and 2 the ordinary ones
  const ability = ids.abilities[slots[[2, 0, 1][(rom[at + 25] >> 4) & 3]] || slots[0]];
  // Centiskorch and its Sevii form share a name and a stone
  const form = { 1143: 'Centiskorch-Mega', 1290: 'Centiskorch-Sevii-Mega' }[id] ?? getMegaForm('radical-red', species, item);
  const mega = item && isMegaStone(item) ? idOf(form) : undefined;
  const isMega = mega !== undefined && Number(mega) !== id;
  if (item && isMegaStone(item) && !isMega) console.log(`No Mega form for ${species} with ${item}`);
  const ivs = u32(at + 4), iv = i => (ivs >>> (5 * i)) & 31;
  return {
    species, level: SCALED[level] ?? level, nature: NATURES[rom[at + 2]] ?? null,
    // As in the documents: before and after Mega Evolving
    ability: isMega ? `${ability}/${ids.abilities[ids.species[mega][2][0]]}` : ability,
    item, moves: [16, 18, 20, 22].map(o => ids.moves[u16(at + o)]).filter(Boolean),
    stats: statsOf(isMega ? mega : id),
    ivs: { hp: iv(0), atk: iv(1), def: iv(2), spa: iv(4), spd: iv(5), spe: iv(3) },
    evs: {},   // Hardcore Mode always comes with Minimal Grinding Mode, which has none
    speedStat: null,
    ...(types && !isMega ? { types } : {}),
  };
}

const teams = new Map();
for (const [table, count] of TABLES) {
  for (let i = 0; i < count; i++) {
    const row = table + 60 * i, party = u32(row + 16) - ROM, number = u32(row + 8);
    if (!teams.has(number)) teams.set(number, Array.from({ length: u32(row + 44) }, (_, k) => readMon(party + 28 * k)));
  }
}

const result = {};
for (const { id: loc, trainers: list } of locations) {
  for (const { id } of list) {
    const numbers = Object.keys(trainers).filter(n => trainers[n][0] === loc && trainers[n][1] === id).map(Number).filter(n => teams.has(n));
    if (!numbers.length) continue;
    // Several numbers are either two trainers fighting together or variants of
    // one. Only Pryce has variants, and the first is the more common.
    const used = id === 'pryce' ? numbers.slice(0, 1) : numbers;
    result[`${loc}/${id}`] = used.flatMap(n => teams.get(n));
  }
}

fs.writeFileSync(OUT, JSON.stringify(result));
fs.writeFileSync(OUT_ONLY, JSON.stringify(hardcoreOnly.map(({ number, id, name, ...place }) => ({
  ...place, trainer: { id, name, tmReward: null, pokepaste: null, team: teams.get(number) },
}))));
const total = locations.reduce((n, l) => n + l.trainers.length, 0);
console.log(`Wrote ${path.relative(ROOT, OUT)}: ${Object.keys(result).length} of ${total} trainers, and ${hardcoreOnly.length} more in ${path.relative(ROOT, OUT_ONLY)}`);
