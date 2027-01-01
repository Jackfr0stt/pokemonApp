#!/usr/bin/env node
/** Check which boss the battle panel shows next. Usage: node etl/validate_next_fight.js [RadicalRed.sav ...] */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const ts = require('typescript');

require.extensions['.ts'] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: { module: 'CommonJS', target: 'ES2022', esModuleInterop: true },
}).outputText, file);
const { previewBattle, storySteps, upcomingFights } = require('../lib/mgba/nextFight.ts');
const { matchup } = require('../lib/mgba/matchup.ts');
const { getLocations } = require('../lib/data.ts');
const RR = 'radical-red', EI = 'emerald-imperium', HARDCORE = 0x1034;

const hex = (size, first, flags) => {
  const bytes = Buffer.alloc(size);
  for (const n of flags) if (n >= first && n < first + size * 8) bytes[(n - first) >> 3] |= 1 << (n & 7);
  return bytes.toString('hex');
};
const beat = numbers => numbers.map(n => 0x500 + n);
const rr = (won, { starter = 2, flags = [HARDCORE] } = {}) => ({ ok: true, starter, progress: hex(0x120, 0, [...beat(won), ...flags]), flags: hex(0xea, 0x900, flags), trainer: '00000000' });
const ei = (won, { starter = 0, flags = [] } = {}) => ({ ok: true, game: EI, starter, progress: hex(0x120, 0, [...beat(won), ...flags]) });
const next = snap => { const { fights, next: at } = upcomingFights(snap); return fights[at]?.trainer.id; };

// Every listed trainer with a number is in the story once
for (const game of [RR, EI]) {
  const listed = new Set(Object.values(require(`../lib/data/${game === RR ? 'rr' : 'ei'}-trainers.json`)).map(([l, t]) => `${l}/${t}`).filter(k => !k.startsWith('hot-house')));
  const placed = storySteps(game).flat().map(f => `${f.locationId}/${f.trainerId}`);
  assert.equal(new Set(placed).size, placed.length, `${game}: nobody twice`);
  assert.deepEqual([...listed].filter(k => !placed.includes(k)), [], `${game}: nobody missing`);
}

assert.equal(next(rr([])), 'if-you-chose-charmander');
assert.equal(next(rr([], { starter: 0 })), 'if-you-chose-bulbasaur');
assert.equal(next(rr([], { starter: 1 })), 'if-you-chose-squirtle');
assert.equal(next(rr([44])), 'bug-catcher-sammy', 'the skipped rival does not hold it up');
assert.equal(next(rr([44], { flags: [] })), 'lass-anne', 'Sammy is only there in Hardcore Mode');
assert.equal(next(rr([45])), 'brock-kun');
assert.equal(next(rr([414, 415, 416, 417, 418])), 'sabrina-double-battle', 'gym leaders cannot be skipped');
assert.equal(next(rr([414, 356])), 'bugsy-pre-surge');
assert.equal(upcomingFights(rr([414, 415, 416], { flags: [0x822] })).fights.find(f => f.trainer.id.startsWith('bugsy')).trainer.id, 'bugsy-post-surge');
assert.equal(next(rr([414, 415, 416, 417, 420, 418, 419, 74, 485, 78])), 'bruno-team-1', 'either of Lorelei\'s teams counts');
const all = game => storySteps(game).flatMap(s => s[0].numbers);
assert.equal(upcomingFights(rr(all(RR))).fights.length, 0);
assert.equal(upcomingFights(ei(all(EI))).fights.length, 0);

assert.match(next(ei([])), /^rival-fight.*route-103/);
assert.match(next(ei([520, 10, 855, 851])), /^roxanne/);
assert.match(next(ei([265, 852, 16])), /grass-starter/);
assert.match(next(ei([265, 852, 16], { starter: 1 })), /fire-starter/);
assert.match(next(ei([265, 852, 16], { starter: 2 })), /water-starter/);
assert.match(next(ei([265, 266, 267, 269])), /^flannery/);

// The preview works out damage for every trainer, in both lists
const party = process.argv.slice(2).map(readSave);
let compared = 0;
for (const [game, flags] of [[RR, []], [RR, [HARDCORE]], [EI, []]]) {
  const snap = game === RR ? rr([], { flags }) : ei([]);
  const { fights } = upcomingFights(snap);
  assert(fights.length > 90 && fights.every(f => getLocations(game, flags.length ? 'hardcore' : '').some(l => l.id === f.locationId)));
  for (const fight of fights) {
    const battle = previewBattle(snap, fight);
    assert(battle.theirs.length, `${fight.key} has a team`);
    for (const b of battle.theirs) {
      assert(b.maxHp > 0 && b.mon.types.length && b.mon.level >= 1, `${fight.key}: ${b.mon.species} is known`);
      const { theirs, mySpeed, theirSpeed } = matchup(battle, b, b);
      assert(theirs.length && mySpeed > 0 && theirSpeed > 0, `${fight.key}: ${b.mon.species} can be compared`);
      compared++;
    }
  }
}
console.log(`${compared} Pokémon of upcoming trainers compared`);

function readSave(file) {
  const data = fs.readFileSync(file);
  let best;
  for (const slot of [0, 0xe000]) {
    const s = {};
    let counter = -1;
    for (let i = 0; i < 14; i++) {
      const part = data.subarray(slot + i * 0x1000, slot + (i + 1) * 0x1000);
      if (part.length < 0x1000 || part.readUInt32LE(0xff8) !== 0x08012025) continue;
      s[part.readUInt16LE(0xff4)] = part;
      counter = part.readUInt32LE(0xffc);
    }
    if (s[1] && s[2] && counter > (best?.counter ?? -1)) best = { counter, block: Buffer.concat([s[1].subarray(0, 0xff0), s[2].subarray(0, 0xff0)]) };
  }
  const { block } = best;
  const mons = Array.from({ length: block[0x34] }, (_, i) => block.subarray(0x38 + i * 100, 0x9c + i * 100).toString('hex'));
  return { file, snap: { ...rr([]), party: mons, progress: block.subarray(0xee0, 0x1000).toString('hex'), starter: block[0x1062] } };
}
for (const { file, snap } of party) {
  const { fights, next: at } = upcomingFights(snap), battle = previewBattle(snap, fights[at]);
  assert.equal(battle.ours.length, snap.party.length);
  const result = matchup(battle, battle.ours[0], battle.theirs[0]);
  console.log(`${path.basename(file)}: next ${fights[at].trainer.name}, ${fights.filter(f => f.skipped).length} skipped, ${fights.length} left; ${battle.ours[0].mon.species} against ${battle.theirs[0].mon.species} Lv ${battle.theirs[0].mon.level}: ${result.mine.map(m => `${m.name} ${Math.round(m.max)}%`).join(', ')}`);
}
console.log('The next boss is right in both games');
