#!/usr/bin/env node
/**
 * Build lib/data/ei-ids.json and lib/data/ei-trainers.json from an Emerald
 * Imperium 1.3.1 ROM: the numeric IDs the game uses in memory, mapped to the
 * names the calculator uses, and which trainer in emerald-imperium.json each of
 * the game's trainer numbers is.
 *
 * Usage: node etl/build_ei_ids.js "/path/to/Emerald Imperium.gba" [--verbose]
 */
const fs = require('fs');
const path = require('path');
const { Generations } = require('@smogon/calc');
const names = require('./rom_names');
const { key, matcher } = names;

const DATA = path.join(__dirname, '..', 'lib', 'data');
const overrides = require('../lib/calc/emerald-imperium-overrides.json');
const fangameStones = require('../lib/calc/fangame-mega-stones.json');
const { locations } = require('../lib/data/emerald-imperium.json');
const gens = [Generations.get(8), Generations.get(9)];
const verbose = process.argv.includes('--verbose');

const romPath = process.argv[2];
if (!romPath) { console.error('Usage: node etl/build_ei_ids.js <rom.gba> [--verbose]'); process.exit(1); }
const rom = fs.readFileSync(romPath);
const u16 = off => rom.readUInt16LE(off), u32 = off => rom.readUInt32LE(off);
const ROM = 0x08000000;
const text = (off, len) => names.text(rom, off, len);

// ─── ROM tables (pokeemerald-expansion 1.10.0 keeps their addresses in its header) ─

if (u32(0x1bc) !== 0x08d5d9d8) { console.error('This is not an Emerald Imperium 1.3.1 ROM.'); process.exit(1); }
const SPECIES = u32(0x1bc) - ROM, SPECIES_SIZE = 260, SPECIES_NAME = 44;
const ITEMS = u32(0x1c8) - ROM, ITEM_SIZE = 80, ITEM_NAME = 20;
const MOVES = u32(0x1cc) - ROM, MOVE_SIZE = 52;
const ABILITIES = u32(0x20c) - ROM, ABILITY_SIZE = 28;
const MOVE_COUNT = u16(0x206), SPECIES_COUNT = u16(0x208), ABILITY_COUNT = u16(0x20a), ITEM_COUNT = 1024;

const TYPES = [, 'Normal', 'Fighting', 'Flying', 'Poison', 'Ground', 'Rock', 'Bug', 'Ghost', 'Steel', , 'Fire', 'Water', 'Grass', 'Electric', 'Psychic', 'Ice', 'Dragon', 'Dark', 'Fairy', 'Stellar'];
const CATEGORIES = ['Physical', 'Special', 'Status'];
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const all = kind => gens.flatMap(g => [...g[kind]].map(x => x.name));

const unresolved = {};
function resolveTable(label, raws, match, fallback) {
  unresolved[label] = [];
  return raws.map((raw, id) => {
    if (id === 0 || !raw || /^[?~-]+$/.test(raw)) return '';
    const hit = match(raw);
    if (hit) return hit;
    unresolved[label].push(`${id}:${raw}`);
    return fallback(raw);
  });
}

const moves = resolveTable('moves', range(MOVE_COUNT, i => { const at = u32(MOVES + MOVE_SIZE * i) - ROM; return at > 0 && at < rom.length ? text(at, 20) : ''; }),
  matcher([...Object.keys(overrides.moves), ...all('moves')]), raw => raw);
// Items the calculator does not know have no effect on damage, so they become "no item"
const items = resolveTable('items', range(ITEM_COUNT, i => text(ITEMS + ITEM_SIZE * i + ITEM_NAME, 20)),
  matcher([...all('items'), ...Object.keys(fangameStones), ...Object.keys(overrides.stones)], { Luxrite: 'Luxite' }), () => '');
const abilities = resolveTable('abilities', range(ABILITY_COUNT, i => text(ABILITIES + ABILITY_SIZE * i, 17)),
  matcher([...Object.keys(overrides.abilities), ...all('abilities')]), raw => raw);

// ─── Species: pick the form whose stats and types are closest to the ROM's ────

const STATS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
const typeKey = types => [...new Set(types)].sort().join();
const candidates = new Map();
for (const g of gens) for (const s of g.species) {
  if (/-(Gmax|Totem|Eternamax)/.test(s.name) || candidates.has(s.name)) continue;
  candidates.set(s.name, { name: s.name, stats: { ...s.baseStats }, types: [...s.types] });
}
for (const [name, ov] of Object.entries(overrides.species)) {
  if (/-Gmax/.test(name)) continue;
  const known = candidates.get(name);
  candidates.set(name, { name, stats: { ...known?.stats, ...ov.baseStats }, types: ov.types ?? known?.types ?? [], dex: known });
}

const seen = new Set(), loose = [], differs = [];
unresolved.species = [];
const species = {};
for (let id = 1; id < SPECIES_COUNT; id++) {
  const at = SPECIES + SPECIES_SIZE * id, b = rom.subarray(at, at + SPECIES_SIZE);
  const raw = text(at + SPECIES_NAME, 13);
  if (!b[0] || !raw || raw.startsWith('?')) continue;
  const stats = { hp: b[0], atk: b[1], def: b[2], spa: b[4], spd: b[5], spe: b[3] };
  const types = [...new Set([TYPES[b[6]], TYPES[b[7]]])];
  const k = key(raw);
  const pool = [...candidates.values()].filter(c => key(c.name) === k || key(c.name.split('-')[0]) === k || key(c.name).startsWith(k));
  const distance = (s, t) => STATS.reduce((sum, x) => sum + Math.abs((s[x] ?? 0) - stats[x]), 0) + (typeKey(t) === typeKey(types) ? 0 : 40);
  const scored = pool.map(c => ({ ...c, score: Math.min(distance(c.stats, c.types), c.dex ? distance(c.dex.stats, c.dex.types) + 1 : Infinity) }))
    .sort((x, y) => x.score - y.score || x.name.length - y.name.length);
  // The first ID with a given name is always the ordinary form
  const ordinary = !seen.has(k) && scored.find(c => key(c.name) === k);
  seen.add(k);
  const pick = ordinary || scored[0];
  if (!pick) unresolved.species.push(`${id}:${raw}`);
  else if (pick.score > 1) loose.push(`${id}:${raw} [${types}] ${Object.values(stats)} -> ${pick.name} (${pick.score})`);

  // [name, growth rate, abilities, ROM stats, ROM types]. The last two are only
  // present where the calculator's own data disagrees with the ROM.
  const row = [pick?.name ?? raw, b[21], [u16(at + 24), u16(at + 26), u16(at + 28)]];
  const wrongStats = !pick || STATS.some(s => pick.stats[s] !== stats[s]), wrongTypes = !pick || typeKey(pick.types) !== typeKey(types);
  if (wrongStats || wrongTypes) {
    differs.push(`${id}:${row[0]}`);
    row.push(wrongStats ? STATS.map(s => stats[s]) : null);
    if (wrongTypes) row.push(types);
  }
  species[id] = row;
}

// ─── Moves the calculator lacks or has different numbers for ──────────────────

const moveData = {};   // name: [type, power, category]; power 0 when the game works it out
moves.forEach((name, id) => {
  if (!name) return;
  const bits = u16(MOVES + MOVE_SIZE * id + 10), type = TYPES[bits & 31], category = CATEGORIES[(bits >> 5) & 3], full = bits >> 7;
  if (!type || !category) return;
  const power = full > 1 ? full : 0;
  const find = g => [...g.moves].find(m => key(m.name) === key(name));
  const known = find(gens[0]) ?? find(gens[1]), own = overrides.moves[name] ?? {};
  const has = { type: own.type ?? known?.type, power: own.basePower ?? known?.basePower ?? 0, category: own.category ?? known?.category ?? 'Status' };
  if (has.type === type && has.category === category && (!power || has.power === power || has.power === 1)) return;
  if (known && category === 'Status' && has.category === 'Status') return;
  moveData[name] = [type, power, category];
  if (verbose) console.log(`move ${name}: ROM ${type} ${power} ${category}; calculator ${has.type} ${has.power} ${has.category}`);
});

const write = (file, data) => { fs.writeFileSync(path.join(DATA, file), JSON.stringify(data)); console.log(`Wrote ${file} (${fs.statSync(path.join(DATA, file)).size} bytes)`); };
// What the Ability Randomizer picks from
const randomAbilities = range(267, i => u16(0xdd753c + 2 * i));
write('ei-ids.json', { game: 'emerald-imperium-1.3.1', species, moves, moveData, items, abilities, randomAbilities });
console.log(`${Object.keys(species).length} species, ${differs.length} with other stats or types than the calculator; ${Object.keys(moveData).length} moves with other numbers`);
for (const [label, list] of Object.entries(unresolved)) console.log(`Unresolved ${label} (${list.length}): ${list.slice(0, verbose ? undefined : 12).join(', ')}`);
if (verbose) console.log(`Inexact species (${loose.length}):\n  ${loose.join('\n  ')}\nDiffering: ${differs.join(', ')}`);

// ─── Trainers ─────────────────────────────────────────────────────────────────

const TRAINERS = 0x54fa40, TRAINER_SIZE = 0x78, TRAINER_COUNT = 861, MEMBER_SIZE = 36;
if (text(TRAINERS + 265 * TRAINER_SIZE + 0x13, 11) !== 'Roxanne') throw new Error('The trainer table is not where it should be.');
const base = name => key(name.split('-')[0]);
const inGame = [];
for (let id = 1; id < TRAINER_COUNT; id++) {
  const row = TRAINERS + TRAINER_SIZE * id, party = u32(row + 4) - ROM, size = rom[row + 0x20];
  if (party <= 0 || party >= rom.length || !size || size > 6) continue;
  inGame.push({ id, boss: (rom[row + 0x21] & 1) !== 0, name: text(row + 0x13, 11), team: range(size, i => ({ base: base(species[u16(party + MEMBER_SIZE * i + 20)]?.[0] ?? ''), level: rom[party + MEMBER_SIZE * i + 26] })) });
}
const bases = new Set(Object.values(species).map(row => base(row[0])));
const TYPOS = { lycaroc: 'lycanroc', trevanant: 'trevenant', mabostiff: 'mabosstiff', crygonal: 'cryogonal' };
const listBase = name => { const k = TYPOS[base(name)] ?? base(name); return bases.has(k) ? k : [...bases].filter(b => b.length > 3 && key(name).includes(b)).sort((a, b) => b.length - a.length)[0] ?? k; };
const listed = locations.flatMap(l => l.trainers.map((t, at) => ({
  loc: l.id, id: t.id, at, name: t.name ?? '',
  team: [...t.team, ...(t.partner?.team ?? [])].filter(m => m.species).map(m => ({ base: listBase(m.species), level: m.level })),
})));

/** Pokémon the two teams share; those of the same level count a little more. */
function shared(list, team) {
  const rest = [...list];
  let same = 0, levels = 0;
  for (const mon of team) {
    let i = rest.findIndex(m => m.base === mon.base && m.level === mon.level);
    if (i >= 0) levels++; else i = rest.findIndex(m => m.base === mon.base);
    if (i >= 0) { same++; rest.splice(i, 1); }
  }
  return { same, levels };
}
// The list tells the rival's fights apart by the player's starter; the game by the rival's
const RIVAL_STARTER = { Water: /^(treecko|grovyle|sceptile)$/, Grass: /^(torchic|combusken|blaziken)$/, Fire: /^(mudkip|marshtomp|swampert)$/ };
const beatsStarter = (l, team) => { const chose = l.name.match(/If You Chose (\w+) Starter/i)?.[1]; return !!chose && team.some(m => RIVAL_STARTER[chose]?.test(m.base)); };
const trainers = {}, matched = new Set();
for (const t of inGame) {
  const options = listed.map(l => {
    const { same, levels } = shared(l.team, t.team);
    const named = t.name && t.name.split(/[^A-Za-z]+/).filter(w => w.length > 1).every(w => key(l.name).includes(key(w)));
    // Two trainers fought together are one entry in the list, so with the right name
    // it is enough that the list has the whole team
    const part = same / t.team.length, whole = same / Math.max(l.team.length, t.team.length);
    return { l, named, whole, part, score: whole + (named ? 0.5 : 0) + (beatsStarter(l, t.team) ? 0.5 : 0) + levels / t.team.length / 4 };
  }).filter(o => o.named ? o.part === 1 || o.whole >= 0.8 : o.whole === 1 && t.team.length > 2).sort((a, b) => b.score - a.score);
  if (!options.length) continue;
  const { l, named, whole, score } = options[0];
  // Easy Mode lowers only the ones the game marks as bosses
  trainers[t.id] = [l.loc, l.id, ...(t.boss ? [l.at] : [])];
  matched.add(l);
  if (verbose) console.log(`${t.id} ${t.name} -> ${l.loc} | ${l.name.replace(/\n/g, ' ')} (${whole.toFixed(2)}${named ? '' : ', other name'})${options[1]?.score === score ? `  TIE with ${options[1].l.name}` : ''}`);
}
write('ei-trainers.json', trainers);
console.log(`${Object.keys(trainers).length} trainer numbers for ${matched.size} of ${listed.length} trainers`);
for (const l of listed.filter(x => !matched.has(x))) {
  const near = inGame.map(t => ({ t, ...shared(l.team, t.team) })).sort((a, b) => b.same - a.same || b.levels - a.levels)[0];
  console.log(`No match: ${l.loc} | ${l.name.replace(/\n/g, ' ')} [${l.team.map(m => m.base)}]; nearest ${near.t.id} ${near.t.name} [${near.t.team.map(m => m.base)}]`);
}
