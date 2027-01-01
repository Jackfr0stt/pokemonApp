#!/usr/bin/env node
/**
 * Build lib/data/rr-trainers.json: which trainer in radical-red.json each of the
 * game's trainer numbers is. Trainers are matched by name and team.
 * Run etl/build_rr_ids.js first.
 *
 * Usage: node etl/build_rr_trainers.js "/path/to/RadicalRed4.1.gba" [--verbose]
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT  = path.join(ROOT, 'lib', 'data', 'rr-trainers.json');
const { species } = require('../lib/data/rr-ids.json');
const { locations } = require('../lib/data/radical-red.json');
const hardcoreOnly = require('./rr-hardcore-only.js');

const romPath = process.argv[2];
if (!romPath) { console.error('Usage: node etl/build_rr_trainers.js <rom.gba>'); process.exit(1); }
const rom = fs.readFileSync(romPath);
const u16 = off => rom.readUInt16LE(off), u32 = off => rom.readUInt32LE(off);
const ROM = 0x08000000;
if (u32(0x144) !== 0x094042cc) { console.error('This is not a Radical Red 4.1 ROM.'); process.exit(1); }

const key = s => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');

// ─── Trainers in the ROM ──────────────────────────────────────────────────────

const TRAINERS = u32(0xfc00) - ROM, TRAINER_COUNT = 743;

function text(off, len) {
  let out = '';
  for (let i = 0; i < len && rom[off + i] !== 0xff; i++) {
    const c = rom[off + i];
    out += c >= 0xbb && c <= 0xd4 ? String.fromCharCode(c - 0xbb + 65) : c >= 0xd5 && c <= 0xee ? String.fromCharCode(c - 0xd5 + 97) : ' ';
  }
  return out.trim();
}
const speciesBase = id => key((species[id]?.[0] ?? '').split('-')[0]);

// Teams with full spreads: 60-byte rows that replace the ordinary team.
function spreadTeams(off, rows) {
  const teams = new Map();
  for (let i = 0; i < rows; i++) {
    const row = off + 60 * i, party = u32(row + 16) - ROM;
    teams.set(u32(row + 8), Array.from({ length: u32(row + 44) }, (_, k) => speciesBase(u16(party + 28 * k))));
  }
  return teams;
}
const DEFAULT_TEAMS = spreadTeams(0x1126340, 108);
const OTHER_TEAMS   = spreadTeams(0x11259dc, 40);
const RESTRICTED    = spreadTeams(0x112c9b4, 153);

const inGame = [];
for (let id = 1; id < TRAINER_COUNT; id++) {
  const row = TRAINERS + 40 * id, party = u32(row + 36) - ROM, size = rom[row] & 1 ? 16 : 8;
  if (party < 0 || party >= rom.length || rom[row + 32] > 6) continue;
  const ordinary = Array.from({ length: rom[row + 32] }, (_, k) => speciesBase(u16(party + size * k + 4)));
  inGame.push({ id, class: rom[row + 1], name: text(row + 4, 12), teams: [DEFAULT_TEAMS.get(id), OTHER_TEAMS.get(id), ordinary].filter(Boolean) });
}

// The ability randomizer leaves these trainer classes alone (code at 0x0907797c),
// and in restricted modes also every trainer with a spread team.
function abilitiesFixed(t) {
  const c = t.class;
  const always = (c >= 1 && c <= 5) || c === 0x14 || c === 0x2f || c === 0x59 || c === 0x5a
    || (c >= 0x38 && c <= 0x57 && ((0xd8000001 >>> (c - 0x38)) & 1) === 1);
  return always ? 2 : RESTRICTED.has(t.id) ? 1 : 0;
}

// ─── Matching ─────────────────────────────────────────────────────────────────

const bases = [...new Set(Object.keys(species).map(speciesBase))].filter(Boolean).sort((a, b) => b.length - a.length);
const known = new Set(bases);
const TYPOS = { duraladon: 'duraludon', ironjuglis: 'ironjugulis' };
function listBase(name) {
  const k = key(name.split('-')[0]);
  return known.has(k) ? k : TYPOS[k] ?? bases.find(b => b.length > 3 && key(name).includes(b)) ?? k;
}
function overlap(a, b) {
  const rest = [...b];
  return a.filter(x => { const i = rest.indexOf(x); if (i < 0) return false; rest.splice(i, 1); return true; }).length;
}

const listed = locations.flatMap(l => l.trainers.map(t => ({
  loc: l.id, id: t.id, name: t.name ?? '',
  team: [...t.team, ...(t.partner?.team ?? [])].filter(m => m.species).map(m => listBase(m.species)),
})));
// The rival can be renamed, and two entries carry no name
const NAMELESS = /^(If you chose|Rival|Champion|Route 23)/;

// Same team as 439, so only the starter tells them apart
const BY_HAND = { 440: 'Champion (If you chose Bulbasaur)' };

const result = {}, matched = new Set();
for (const t of inGame) {
  if (!t.name) continue;
  const options = listed.filter(l => BY_HAND[t.id] ? l.name === BY_HAND[t.id] : NAMELESS.test(l.name) ? /^(Terry|Brendan)$/.test(t.name) : t.name.split(/\s+/).every(word => key(l.name).includes(key(word))))
    .map(l => ({ l, score: Math.max(...t.teams.map(team => {
      const same = overlap(l.team, team);
      // Two-trainer battles are one entry in the list, so half of its team is enough
      return same === team.length && same > 1 ? 1 + same / l.team.length : same / Math.max(l.team.length, team.length);
    })) }))
    .filter(o => o.score >= 0.8).sort((a, b) => b.score - a.score);
  if (!options.length) continue;
  const { l } = options[0];
  result[t.id] = [l.loc, l.id, abilitiesFixed(t)];
  matched.add(l);
  if (process.argv.includes('--verbose')) console.log(`${t.id} ${t.name} -> ${l.loc} | ${l.name.replace(/\n/g, ' ')} (${options[0].score.toFixed(2)}, abilities ${result[t.id][2]})`);
}

for (const { number, loc, id } of hardcoreOnly) {
  if (result[number]) throw new Error(`${number} is already ${result[number]}`);
  result[number] = [loc, id, abilitiesFixed(inGame.find(t => t.id === number))];
}

fs.writeFileSync(OUT, JSON.stringify(result));
console.log(`Wrote ${path.relative(ROOT, OUT)}: ${Object.keys(result).length} trainer numbers for ${matched.size} of ${listed.length} trainers`);
const missing = listed.filter(l => !matched.has(l));
for (const l of missing) {
  const near = inGame.flatMap(t => [...t.teams, RESTRICTED.get(t.id) ?? []].map(team => ({ t, n: overlap(l.team, team) }))).sort((a, b) => b.n - a.n)[0];
  console.log(`No match: ${l.loc} | ${l.name.replace(/\n/g, ' ')} [${l.team}]; nearest ${near.t.id} ${near.t.name} (${near.n} in common)`);
}
