#!/usr/bin/env node
/** Check Radical Red's Hardcore Mode trainer list. Usage: node etl/validate_rr_hardcore.js */
const fs = require('fs');
const assert = require('assert');
const ts = require('typescript');

require.extensions['.ts'] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: { module: 'CommonJS', target: 'ES2022', esModuleInterop: true },
}).outputText, file);
const { getLocations, getTrainer } = require('../lib/data.ts');
const { getSpeciesTypes } = require('../lib/calc/index.ts');
const only    = require('./rr-hardcore-only.js');
const numbers = require('../lib/data/rr-trainers.json');
const GAME = 'radical-red';

const normal = getLocations(GAME, ''), hard = getLocations(GAME, 'hardcore');
const keys = list => list.flatMap(l => l.trainers.map(t => `${l.id}/${t.id}`));
const added = new Set(only.map(t => `${t.loc}/${t.id}`));

assert.equal(new Set(keys(hard)).size, keys(hard).length, 'every trainer is listed once');
assert.deepEqual(keys(hard).filter(k => !added.has(k)), keys(normal), 'the others keep their order');
assert.equal(keys(hard).length, keys(normal).length + only.length);
assert.equal(new Set(hard.map(l => l.id)).size, hard.length, 'every location is listed once');

for (const { number, loc, id, name, before, next } of only) {
  assert.deepEqual(numbers[number].slice(0, 2), [loc, id], `${name} is recognised in a battle`);
  assert.equal(getTrainer(GAME, loc, id), undefined, `${name} is not in the Normal Mode list`);
  const place = hard.find(l => l.id === loc).trainers;
  if (before) assert(place.findIndex(t => t.id === id) < place.findIndex(t => t.id === before), `${name} is in place`);
  if (next) assert(hard.findIndex(l => l.id === loc) < hard.findIndex(l => l.id === next), `${loc} is in place`);
  const { team } = getTrainer(GAME, loc, id, 'hardcore');
  assert(team.length >= 3, `${name} has a team`);
  for (const m of team) {
    assert(getSpeciesTypes(m.species).length && m.ability && m.nature && m.moves.length, `${name}'s ${m.species} is complete`);
  }
}
assert.deepEqual(getTrainer(GAME, 'viridian-forest', 'bug-catcher-sammy', 'hardcore').team.map(m => m.species), ['Kricketune', 'Dustox', 'Volbeat']);
console.log(`Hardcore Mode lists ${keys(hard).length} trainers, ${only.length} of them only there`);
