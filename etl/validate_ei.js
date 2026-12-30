#!/usr/bin/env node
/**
 * Checks the app's Emerald Imperium data against the official 1.3.1 numbers in
 * etl/emerald-imperium-1.3.1.json, through the calculator the app uses.
 *
 *   node etl/validate_ei.js
 */
const fs   = require('fs');
const path = require('path');
const ts   = require('typescript');

require.extensions['.ts'] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: { module: 'CommonJS', target: 'ES2022', esModuleInterop: true },
}).outputText, file);

const calc     = require('../lib/calc/index.ts');
const official = require('./emerald-imperium-1.3.1.json');
const data     = require('../lib/data/emerald-imperium.json');

const EI = 'emerald-imperium', RR = 'radical-red';
let failed = 0;

function check(label, problems) {
  if (problems.length) failed++;
  console.log(`${problems.length ? 'FAIL' : 'PASS'}  ${label}${problems.length ? `\n      ${problems.slice(0, 10).join('\n      ')}` : ''}`);
}
const same = (label, got, want) => check(label, JSON.stringify(got) === JSON.stringify(want) ? [] : [`got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`]);
const near = (label, got, want) => check(label, Math.abs(got - want) <= want * 0.03 ? [] : [`got ${got}, want about ${want}`]);

const mon    = (species, more = {}) => ({ species, level: 60, nature: 'Hardy', evs: {}, ...more });
const damage = (attacker, defender, move, game = EI) => calc.runCalc(game, attacker, defender, move)?.damage.at(-1) ?? 0;
const ratio  = (a, b) => a / b;

// ─── The numbers ─────────────────────────────────────────────────────────────

const wrong = { stats: [], types: [], abilities: [], picker: [] };
const all = new Set(calc.getAllSpecies(EI));
for (const [name, want] of Object.entries(official.species)) {
  const got = calc.getMonInGame(EI, mon(name));
  const compare = (key, a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) wrong[key].push(`${name}: ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); };
  if (want.baseStats) compare('stats', got.baseStats, want.baseStats);
  if (want.types)     compare('types', got.types, want.types);
  if (want.abilities) compare('abilities', calc.getSpeciesAbilities(EI, name), Object.values(want.abilities));
  if (name.includes('-Mega') && (!all.has(name) || !calc.isKnownSpecies(EI, name) || !calc.getComputedStats(got))) wrong.picker.push(name);
}
check('base stats match the 1.3.1 sheet', wrong.stats);
check('types match the 1.3.1 sheet', wrong.types);
check('abilities match the 1.3.1 sheet', wrong.abilities);
check('every Mega can be picked and has stats', wrong.picker);

// The game's own numbers for these two are not the sheet's, and the game decides
const ROM_POWER = { Octazooka: 65, 'Fury Attack': 20 };
check('moves match the 1.3.1 sheet', Object.entries(official.moves).flatMap(([name, want]) => {
  const got = calc.getMoveDetails(EI, name);
  const ok = got.type === want.type && got.category === want.category && (!want.basePower || got.power === (ROM_POWER[name] ?? want.basePower));
  return ok ? [] : [`${name}: ${JSON.stringify(got)}, want ${JSON.stringify(want)}`];
}));
same('powers that were cut off or the Z-Move\'s', ['Icicle Spear', 'Sucker Punch', 'Headlong Rush', 'Raging Fury', 'Hex', 'Weather Ball'].map(m => calc.getMoveDetails(EI, m).power), [25, 70, 120, 120, 65, 50]);

// ─── The lists ───────────────────────────────────────────────────────────────

const team = data.locations.flatMap(l => l.trainers.flatMap(t => t.team.map(m => ({ ...m, trainer: t.name }))));
check('no notes among the moves', team.filter(m => m.moves.length > 4 || m.moves.some(x => x.length > 24)).map(m => `${m.trainer}: ${m.species}`));
check('every trainer Pokémon has types', team.filter(m => !calc.getMonInGame(EI, { ...mon(m.species), baseStats: m.stats }).types?.length).map(m => m.species));
same('Mega Stones', data.megaStones, official.megaStones);
check('every Mega Stone is an item in the calculator', official.megaStones.filter(s => !calc.isMegaStone(s.stone)).map(s => s.stone));
check('codes', data.codes.some(c => c.code === 'Mega') ? [] : ['Mega is missing']);

// ─── Rules ───────────────────────────────────────────────────────────────────

const lax = mon('Snorlax');
near('Iron Fist gives 30%', ratio(damage(mon('Hitmonchan', { ability: 'Iron Fist' }), lax, 'Drain Punch'), damage(mon('Hitmonchan', { ability: 'Inner Focus' }), lax, 'Drain Punch')), 1.3);
near('Striker gives 30% to kicks', ratio(damage(mon('Blaziken', { ability: 'Striker' }), lax, 'Pyro Ball'), damage(mon('Blaziken', { ability: 'Speed Boost' }), lax, 'Pyro Ball')), 1.3);
near('Mega Launcher boosts Flash Cannon', ratio(damage(mon('Clawitzer', { ability: 'Mega Launcher' }), lax, 'Flash Cannon'), damage(mon('Clawitzer', { ability: 'Damp' }), lax, 'Flash Cannon')), 1.5);
near('ORAORAORAORA! adds a second punch', ratio(damage(mon('Machamp-Mega', { ability: 'ORAORAORAORA!' }), lax, 'Drain Punch'), damage(mon('Machamp-Mega', { ability: 'Damp' }), lax, 'Drain Punch')), 1.5);
near('Water Compaction halves Water', ratio(damage(mon('Milotic'), mon('Palossand', { ability: 'Water Compaction' }), 'Surf'), damage(mon('Milotic'), mon('Palossand', { ability: 'Damp' }), 'Surf')), 0.5);
near('Explosion halves the defence', ratio(damage(lax, mon('Blissey'), 'Explosion'), damage(lax, mon('Blissey'), 'Explosion', RR)), 2);
const boom = calc.runCalc(EI, mon('Snorlax'), mon('Gengar', { types: ['Poison'] }), 'Explosion');
same('the KO text counts it as well', [boom.percentMin > 100, boom.koChance], [true, 'guaranteed OHKO']);
same('Bone Zone hits Flying, other abilities do not', [damage(mon('Marowak', { ability: 'Bone Zone' }), mon('Pidgeot'), 'Bonemerang') > 0, damage(mon('Marowak', { ability: 'Rock Head' }), mon('Pidgeot'), 'Bonemerang')], [true, 0]);
same('Corrosion hits Steel, other abilities do not', [damage(mon('Crobat', { ability: 'Corrosion' }), mon('Registeel'), 'Sludge Bomb') > 0, damage(mon('Crobat', { ability: 'Sniper' }), mon('Registeel'), 'Sludge Bomb')], [true, 0]);
same('Draco Barrage hits Fairy', damage(mon('Garchomp'), mon('Clefable'), 'Draco Barrage') > 0, true);
const barrage = (boosts) => damage(mon('Garchomp', { boosts }), mon('Blissey'), 'Draco Barrage');
same('Draco Barrage uses the better attack', barrage() > 3 * damage(mon('Garchomp'), mon('Blissey'), 'Dragon Pulse'), true);
same('Quick Feet doubles Speed here, not in Radical Red', [EI, RR].map(g => calc.getAbilityStatMods(mon('Jolteon', { ability: 'Quick Feet', status: 'brn' }), {}, g).speMult), [2, 1.5]);
same('Empoleon\'s two Megas are told apart', ['Empoleonite O', 'Empoleonite D'].map(i => calc.getMegaForm(EI, 'Empoleon', i)), ['Empoleon-Mega-O', 'Empoleon-Mega-D']);
same('forms of Empoleon', calc.getSpeciesForms(EI, 'Empoleon-Mega-O'), ['Empoleon', 'Empoleon-Mega-D']);
same('Radical Red keeps its own abilities', calc.getSpeciesAbilities(RR, 'Crobat').includes('Corrosion'), false);
same('Radical Red does not get Emerald Imperium\'s Torchic', calc.getSpeciesAbilities(RR, 'Torchic').includes('Striker'), false);

// ─── The trainer list ────────────────────────────────────────────────────────

const listed = data.locations.flatMap(l => l.trainers), sizeOf = id => listed.find(t => t.id === id)?.team.length;
check('every listed Pokémon is complete', listed.flatMap(t => t.team.flatMap(m =>
  m.species && calc.isKnownSpecies(EI, m.species) && m.level && m.nature && m.ability && m.moves.length ? [] : [`${t.id}: ${JSON.stringify(m)}`])));
// Teams of more than three take two rows in the sheet; these were cut short once
same('teams have all their Pokémon', ['roxanne', 'wattson', 'dawn-route-111', 'roark-outside-shoal-cave'].map(sizeOf), [4, 5, 5, 6]);
same('trainers and Pokémon in the list', [listed.length, listed.reduce((n, t) => n + t.team.length, 0)], [137, 677]);

const { getLocations } = require('../lib/data.ts');
const roxanne = mode => getLocations(EI, mode).flatMap(l => l.trainers).find(t => t.id === 'roxanne').team.map(m => m.level);
const dawnIn = mode => { const m = getLocations(EI, mode).flatMap(l => l.trainers).find(t => t.id === 'dawn-route-111').team[4]; return [m.level, m.evs.hp]; };
const firstRival = mode => getLocations(EI, mode)[0].trainers.find(t => t.id.startsWith('rival-fight-brendan-may-route-103')).team[0].level;
same('Easy Mode takes 2 levels off bosses', [roxanne(''), roxanne('easy'), dawnIn('easy')], [[14, 15, 15, 15], [12, 13, 13, 13], ['Highest Lv -3', 252]]);
same('the first rival fight is not a boss', [firstRival(''), firstRival('easy')], [5, 5]);
same('Minimal Grinding Mode has no EVs', [dawnIn(''), dawnIn('no-evs'), dawnIn('easy+no-evs')], [['Highest Lv -1', 252], ['Highest Lv -1', 0], ['Highest Lv -3', 0]]);

// ─── Reading the running game ────────────────────────────────────────────────
// Two battles recorded in the game, both with the Ability Randomizer and Minimal
// Grinding Mode on. Every stat worked out must be the one the game stored.

const { decodeBattle, decodeSnapshot } = require('../lib/mgba/decode.ts');
const sample = require('./ei-sample.json');
const dawn = decodeBattle(sample.trainer), wild = decodeBattle(sample.wild);

check('stats of recorded Pokémon are the game\'s', [dawn, wild].flatMap((battle, i) => {
  const { battle: raw } = i ? sample.wild : sample.trainer;
  return battle.team.flatMap((m, at) => {
    const b = Buffer.from(raw.party[at], 'hex'), stats = calc.getComputedStats(calc.getMonInGame(EI, m));
    const want = [88, 90, 92, 96, 98, 94].map(o => b.readUInt16LE(o)), got = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'].map(s => stats[s]);
    return String(got) === String(want) ? [] : [`${m.species}: ${got}, want ${want}`];
  });
}));
same('a trainer is recognised', [dawn.game, dawn.locationId, dawn.trainerId, dawn.theirs[dawn.theirsOut[0]].mon.species], [EI, 'badge-4-flannery', 'dawn-route-111', 'Lopunny']);
same('a trainer keeps its ability with the randomizer on', [dawn.team[0].ability, dawn.theirs[dawn.theirsOut[0]].mon.ability], ['Limber', 'Limber']);
same('a wild Pokémon has the randomizer\'s', [wild.number, wild.team[0].species, wild.team[0].ability, wild.theirs[0].mon.ability], [0, 'Samurott-Hisui', 'White Smoke', 'White Smoke']);
same('party and boxes are read', decodeSnapshot(sample.trainer).length, sample.trainer.party.length + sample.trainer.boxes.length);
const damaged = sample.wild.battle.party[0].replace(/^(.{70})(.)/, (_, a, c) => a + (c === '0' ? '1' : '0'));
same('a damaged record is left out', decodeBattle({ ...sample.wild, battle: { ...sample.wild.battle, party: [damaged] } }), null);

console.log(failed ? `\n${failed} failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
