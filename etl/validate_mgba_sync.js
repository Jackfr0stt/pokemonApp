#!/usr/bin/env node
/**
 * Check the mGBA box decoder against real Radical Red 4.1 saves (read-only).
 * For each party member, the stats the calculator computes must equal the ones
 * the game stored. Also checks PC records and the box-merge rules.
 *
 * Usage: node etl/validate_mgba_sync.js save1.sav [save2.sav ...]
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const ts = require('typescript');

require.extensions['.ts'] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: { module: 'CommonJS', target: 'ES2022', esModuleInterop: true },
}).outputText, file);
const { decodeMon, decodeSnapshot, mergeBox } = require('../lib/mgba/decode.ts');
const { getAllMoves, getAllItems, runCalc } = require('../lib/calc/index.ts');
const { calcStat, Generations } = require('@smogon/calc');

const hex = b => Buffer.from(b).toString('hex');

function readSave(file) {
  const data = fs.readFileSync(file);
  let best = { counter: -1 };
  for (const slot of [0, 0xe000]) {
    const sections = {};
    let counter = -1;
    for (let i = 0; i < 14; i++) {
      const s = data.subarray(slot + i * 0x1000, slot + (i + 1) * 0x1000);
      if (s.readUInt32LE(0xff8) !== 0x08012025) continue;
      sections[s.readUInt16LE(0xff4)] = s;
      counter = s.readUInt32LE(0xffc);
    }
    if (Object.keys(sections).length === 14 && counter > best.counter) best = { counter, sections };
  }
  const { sections } = best;
  const party = [], boxes = [];
  for (let i = 0; i < sections[1][0x34]; i++) party.push(hex(sections[1].subarray(0x38 + i * 100, 0x9c + i * 100)));
  const storage = Buffer.concat([5, 6, 7, 8, 9, 10, 11, 12, 13].map(i => sections[i].subarray(0, i === 13 ? 0x450 : 0xff0)));
  for (let o = 4; o + 58 <= 4 + 19 * 30 * 58; o += 58) if (storage.readUInt16LE(o + 28)) boxes.push(hex(storage.subarray(o, o + 58)));
  return { ok: true, party, boxes };
}

const gen = Generations.get(8);
const moves = new Set(getAllMoves()), items = new Set(getAllItems());
let failures = 0, partyChecked = 0, boxed = 0, sample;
const fail = msg => { failures++; console.log(`  FAIL ${msg}`); };
const unknown = new Set();
const { getBaseStats } = require('../lib/calc/index.ts');
const overrides = require('../lib/calc/radical-red-overrides.json').species;

for (const file of process.argv.slice(2)) {
  const snap = readSave(file);
  const mons = decodeSnapshot(snap);
  console.log(`${path.basename(path.dirname(file))}/${path.basename(file)}: ${snap.party.length} party, ${snap.boxes.length} boxed, ${mons.length} decoded`);
  if (mons.length !== snap.party.length + snap.boxes.length) console.log('  (eggs or unreadable records were skipped)');
  if (mons.length > 8) sample = mons;
  boxed += snap.boxes.length;

  for (const record of snap.party) {
    const mon = decodeMon(record);
    if (!mon) continue;
    const raw = Buffer.from(record, 'hex');
    const inGame = { hp: raw.readUInt16LE(88), atk: raw.readUInt16LE(90), def: raw.readUInt16LE(92), spe: raw.readUInt16LE(94), spa: raw.readUInt16LE(96), spd: raw.readUInt16LE(98) };
    const base = mon.baseStats ?? { ...getBaseStats(mon.species), ...overrides[mon.species]?.baseStats };
    for (const s of Object.keys(inGame)) {
      const got = calcStat(gen, s, base[s], mon.ivs[s], mon.evs[s], mon.level, mon.nature);
      if (got !== inGame[s]) fail(`${mon.species} Lv${mon.level} ${s}: calculator ${got}, game ${inGame[s]}`);
    }
    // The same Pokémon as a PC record must decode to the same result.
    const box = Buffer.alloc(58);
    raw.copy(box, 0, 0, 28); raw.copy(box, 28, 32, 43);
    let packed = 0n;
    [44, 46, 48, 50].forEach((o, i) => { packed |= BigInt(raw.readUInt16LE(o)) << BigInt(10 * i); });
    for (let i = 0; i < 5; i++) box[39 + i] = Number((packed >> BigInt(8 * i)) & 255n);
    raw.copy(box, 44, 56, 62); raw.copy(box, 50, 68, 76);
    const again = decodeMon(hex(box));
    if (JSON.stringify(again) !== JSON.stringify(mon)) fail(`${mon.species}: party and PC records decode differently (Lv ${mon.level} vs ${again?.level})`);
    partyChecked++;
  }
  for (const m of mons) {
    for (const mv of m.moves) if (mv && !moves.has(mv)) unknown.add(`move ${mv}`);
    if (m.item && !items.has(m.item)) unknown.add(`item ${m.item}`);
    const hit = m.moves.map(mv => mv && runCalc('radical-red', m, { species: 'Snorlax', level: 50, nature: 'Hardy', evs: {} }, mv)).filter(Boolean);
    if (!hit.length && m.moves[0]) unknown.add(`no damage result: ${m.species} ${m.moves.join('/')}`);
  }
}
console.log(`${partyChecked} party members compared with the game's own stats, ${boxed} PC records decoded`);
if (unknown.size) console.log(`Not in the calculator's lists: ${[...unknown].join(', ')}`);

if (sample) {
  const none = new Set();
  const manual = { id: 'x', species: 'Pikachu', level: 5, nature: 'Hardy', item: '', moves: ['', '', '', ''], evs: {} };
  const first = mergeBox([manual], sample, none, none);
  assert.equal(first.length, sample.length + 1);
  assert.equal(first[0], manual, 'manual Pokémon are kept');
  assert.equal(mergeBox(first, sample, none, none), first, 'no change returns the same box');
  const edited = first.map((m, i) => i === 1 ? { ...m, item: 'Choice Band' } : m);
  assert.equal(mergeBox(edited, sample, none, none), edited, 'edits last while the game data is unchanged');
  const levelled = sample.map((m, i) => i === 0 ? { ...m, level: m.level + 1 } : m);
  const after = mergeBox(edited, levelled, none, none);
  assert.equal(after[1].level, sample[0].level + 1); assert.equal(after.length, first.length); assert.equal(after[2], first[2]);
  assert.equal(mergeBox(first, sample.slice(1), none, none), first, 'briefly missing Pokémon stay');
  assert.equal(mergeBox(first, sample.slice(1), new Set([sample[0].id]), none).length, first.length - 1, 'released Pokémon go');
  assert.equal(mergeBox([manual], sample, none, new Set([sample[0].id])).length, sample.length, 'deleted Pokémon stay deleted');
  console.log('Merge rules OK');
}
console.log(failures ? `${failures} FAILURES` : 'All checks passed');
process.exit(failures ? 1 : 0);
