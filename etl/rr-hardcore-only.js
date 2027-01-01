/**
 * Trainers with a team of their own in Hardcore Mode that radical-red.json leaves
 * out, because in Normal Mode they are ordinary trainers. In the order they are met.
 *
 * number  the game's trainer number; its place on the map comes from the ROM
 * loc     location in radical-red.json, or a new one with a name, put before `next`
 * before  the trainer it goes in front of; at the end of the location without it
 */
module.exports = [
  { number: 104, name: 'Bug Catcher Sammy',   loc: 'viridian-forest', before: 'lass-anne' },
  { number: 117, name: 'Lass Sally',          loc: 'route-3', locName: 'Route 3', next: 'mt-moon' },
  { number: 146, name: 'Camper Jeff',         loc: 'route-6', locName: 'Route 6', next: 's-s-anne' },
  { number: 423, name: 'Gentleman Tucker',    loc: 'vermillion-city-surge', before: 'lt-surge' },
  { number: 154, name: 'Picnicker Alicia',    loc: 'route-9', before: 'picnicker-caitlin-route-9' },
  { number: 474, name: 'Picnicker Dana',      loc: 'rock-tunnel', locName: 'Rock Tunnel', next: 'lavender-town-morty' },
  { number: 163, name: 'Pokémaniac Herman',   loc: 'route-10', locName: 'Route 10', next: 'lavender-town-morty' },
  { number: 171, name: 'Super Nerd Aidan',    loc: 'route-8', before: 'ace-trainer-cole-route-8' },
  { number: 448, name: 'Channeler Ruth',      loc: 'pokemon-tower-marowack', before: 'ghost-omni-boost-252-hp-evs-only-minimal-grinding-mode' },
  { number: 369, name: 'Rocket Grunt 1 (Pokémon Tower)', loc: 'pokemon-tower-marowack' },
  { number: 370, name: 'Rocket Grunt 2 (Pokémon Tower)', loc: 'pokemon-tower-marowack' },
  { number: 371, name: 'Rocket Grunt 3 (Pokémon Tower)', loc: 'pokemon-tower-marowack' },
  { number: 292, name: 'Juggler Kayden',      loc: 'fuschia-city-koga-brendan', before: 'koga' },
  { number: 335, name: 'Scientist Ted (Pokémon Mansion)', loc: 'cinnabar-island', before: 'burglar-max' },
  { number: 219, name: 'Burglar Lewis (Pokémon Mansion)', loc: 'cinnabar-island', before: 'burglar-max' },
  { number: 70,  name: 'Rocket Grunt 1 (Cerulean Cave)', loc: 'cerulean-cave-giovanni-rocket', before: 'archer' },
  { number: 72,  name: 'Rocket Grunt 2 (Cerulean Cave)', loc: 'cerulean-cave-giovanni-rocket', before: 'archer' },
].map(t => ({ ...t, id: t.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') }));
