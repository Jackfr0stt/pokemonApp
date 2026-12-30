// Puts the official Emerald Imperium 1.3.1 numbers into the calculator's data.
//
//   node etl/build_ei_overrides.js
//
// Reads etl/emerald-imperium-1.3.1.json and updates
// lib/calc/emerald-imperium-overrides.json, which etl/extract_calc_data.py takes
// from hzla's calculator. That data has mistakes in its move powers: some are cut
// off (Icicle Spear 5 instead of 25) and some are the Z-Move's (Hex 160).
// Running this again changes nothing.
const fs   = require('fs');
const path = require('path');
const { Generations } = require('@smogon/calc');

const FILE     = path.join(__dirname, '../lib/calc/emerald-imperium-overrides.json');
const official = require('./emerald-imperium-1.3.1.json');
const out      = JSON.parse(fs.readFileSync(FILE, 'utf8'));

const id     = name => name.toLowerCase().replace(/[^a-z0-9]/g, '');
const normal = name => [8, 9].map(g => Generations.get(g).moves.get(id(name))).find(Boolean);
const zPower = name => Generations.get(7).moves.get(id(name))?.zMove?.basePower;

const repaired = [];
for (const [name, move] of Object.entries(out.moves)) {
  if (official.moves[name] || move.basePower === undefined) continue;
  const real   = normal(name)?.basePower ?? 0;
  const power  = move.basePower;
  const cutOff = power > 1 && power < 10 && real >= 10;
  const zMove  = power !== real && real > 0 && power === zPower(name);
  if (cutOff || zMove) {
    repaired.push(`${name} ${power} -> ${real}`);
    delete move.basePower;
  }
}
for (const [name, move] of Object.entries(official.moves)) out.moves[name] = { ...out.moves[name], ...move };
for (const [name, mon] of Object.entries(official.species)) out.species[name] = { ...out.species[name], ...mon };

// ─── What the sheet and the changelogs say in words ──────────────────────────

const flag = (key, ...names) => {
  for (const name of names) out.moves[name] = { ...out.moves[name], flags: { ...out.moves[name]?.flags, [key]: true } };
};
flag('kick', 'Pyro Ball');
flag('launcher', 'Flash Cannon', 'Armor Cannon');
flag('bone', 'Bone Club', 'Bone Rush', 'Bonemerang', 'Shadow Bone');

// Halving the target's defence doubles the damage
for (const name of ['Explosion', 'Self-Destruct', 'Misty Explosion']) out.moves[name].damageMult = 2;
Object.assign(out.moves['Draco Barrage'], { betterStat: true, ignoresType: 'Fairy' });

Object.assign(out.abilities, {
  'Iron Fist':        { kind: 'offFlag', flag: 'punch', mult: 1.3 / 1.2 },   // the library already gives 20%
  'Mega Launcher':    { kind: 'offFlag', flag: 'launcher', mult: 1.5 },
  'Liquid Voice':     { kind: 'offFlag', flag: 'sound', mult: 1.2 },
  'Illusion':         { kind: 'offAll', mult: 1.3 },
  'Water Compaction': { kind: 'defTypeMult', typeName: 'Water', mult: 0.5 },
  'Corrosion':        { kind: 'pierce', moveType: 'Poison', typeName: 'Steel' },
  'Bone Zone':        { kind: 'pierce', flag: 'bone' },
});

// Stones that Radical Red does not have, and who holds them
out.stones = {
  'Torterrite': 'Torterra', 'Empoleonite O': 'Empoleon', 'Empoleonite D': 'Empoleon', 'Infernapite': 'Infernape',
  'Luxite': 'Luxray', 'Roseradite': 'Roserade', 'Dusknoirite': 'Dusknoir', 'Slakite': 'Slaking', 'Grimmite': 'Grimmsnarl',
};

fs.writeFileSync(FILE, JSON.stringify(out));
console.log(`${Object.keys(out.species).length} species, ${Object.keys(out.moves).length} moves`);
if (repaired.length) console.log(`Repaired powers: ${repaired.join(', ')}`);
