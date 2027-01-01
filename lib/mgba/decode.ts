import ids from '../data/rr-ids.json';
import trainers from '../data/rr-trainers.json';
import type { CalcField, CalcMon } from '../calc';
import type { GameId } from '../GameContext';
import { imperiumMode, type GameMode } from '../gameMode';
import type { BoxMon } from '../myBox';
import { levelFromExp, NATURES, toBytes, u16, u32 } from './bytes';
import * as imperium from './imperium';

// Radical Red's engine (CFRU) stores Pokémon unencrypted. Party records are 100
// bytes; PC records are the same data packed into 58 bytes, without the level.

export interface MgbaSnapshot {
  ok:     boolean;
  error?: string;
  game?:  GameId;    // Radical Red when absent; the records of the two differ
  party?: string[];  // hex, 100 bytes each
  boxes?: string[];  // hex, 58 bytes each (80 in Emerald Imperium)
  trainer?: string;  // hex, the player's 4-byte trainer ID
  flags?:   string;  // hex, the game's flags from 0x900 on (0x260 in Emerald Imperium)
  progress?: string; // hex, the flags before 0x900, badges among them
  difficulty?: number;   // Emerald Imperium's: 0 Normal, 1 Easy
  starter?:  number;     // which of the three was chosen, in the game's own order
  battle?:  {
    trainer: number;   // 0 for a wild Pokémon
    double: boolean; active: number; party: string[];
    slots?: string;    // hex, party positions of the four battlers
    mons?: string;     // hex, 88 bytes for each battler (96 in Emerald Imperium)
    weather?: string; sides?: string; terrain?: number; trickRoom?: boolean;
    tailwind?: string; // hex, turns left on our side and theirs
    field?: string;    // hex, Emerald Imperium's terrain and Trick Room
  };
}

// Stats and types are only present where the calculator's own data differs from the ROM.
type SpeciesRow = [name: string, growth: number, abilities: number[], stats?: number[] | null, types?: string[]];
const SPECIES = ids.species as unknown as Record<string, SpeciesRow | undefined>;

const PARTY_BYTES = 100;
const BOX_BYTES   = 58;

/** Location and trainer id in radical-red.json, and when its abilities are never randomized (0 no, 1 in Hardcore Mode, 2 always). */
type ListedTrainer = [location: string, trainer: string, fixedAbilities: number];
const TRAINERS = trainers as unknown as Record<string, ListedTrainer | undefined>;

/** What the running save does to abilities. */
interface AbilityRules {
  trainerId:  number;
  randomized: boolean;
  restricted: boolean; // modes that swap out some strong abilities
}

const FIRST_FLAG = 0x900;

const HARDCORE = 0x1034, RESTRICTED = 0x103c;

function flagReader(flags: string) {
  const bytes = toBytes(flags);
  return (n: number) => ((bytes[(n - FIRST_FLAG) >> 3] >> (n & 7)) & 1) !== 0;
}

/** The modes the save is in; undefined when the snapshot does not tell. */
export function modeOf(snap: MgbaSnapshot): GameMode | undefined {
  if (snap.game === 'emerald-imperium') {
    const rules = imperium.rulesOf(snap);
    return rules && imperiumMode(snap.difficulty === imperium.EASY, rules.noEvs);
  }
  return snap.flags ? (flagReader(snap.flags)(HARDCORE) ? 'hardcore' : '') : undefined;
}

function abilityRules(snap: MgbaSnapshot, opponent?: ListedTrainer): AbilityRules | undefined {
  if (!snap.trainer || !snap.flags) return undefined;
  const flag = flagReader(snap.flags);
  const restricted = flag(HARDCORE) || flag(RESTRICTED);
  // Many trainers keep their normal abilities (ROM code at 0x0907797c)
  const exempt = opponent !== undefined && (opponent[2] === 2 || (opponent[2] === 1 && flag(HARDCORE)) || flag(0x104e));
  return {
    trainerId:  u32(toBytes(snap.trainer), 0),
    // Ability randomizer, unless in a battle facility or a mode that ignores it
    randomized: !exempt && flag(0x942) && !flag(0x930) && !flag(0x1042) && !flag(0x104b),
    restricted,
  };
}

const SWAPS = ids.restrictedSwaps as unknown as Record<string, [number, Record<string, number>?] | undefined>;

/** The ability the game gives a Pokémon, from its normal one (ROM code at 0x090796bc). */
function abilityInSave(ability: number, species: number, originalTrainer: number, rules: AbilityRules): number {
  if (!ability) return ability;
  if (rules.randomized) {
    const list = rules.restricted ? ids.randomAbilities.restricted : ids.randomAbilities.normal;
    const id = Math.max(rules.trainerId, 1);
    let n = ((id & 0xffff) % list.length + ability + species) & 0xffff;
    if (n >= list.length) n = n - list.length + 2;
    ability = list[(n ^ ((id >>> 16) % 255)) % list.length];
  }
  if (rules.restricted && originalTrainer === rules.trainerId) {
    const swap = SWAPS[ability];
    if (swap) ability = swap[1]?.[species] ?? swap[0];
  }
  return ability;
}

/** Decode one record, or return null for eggs, empty slots and unreadable data. */
export function decodeMon(hex: string, rules?: AbilityRules): BoxMon | null {
  const b = toBytes(hex);
  const inParty = b.length === PARTY_BYTES;
  if (!inParty && b.length !== BOX_BYTES) return null;

  const growthAt = inParty ? 32 : 28;
  const evAt     = inParty ? 56 : 44;
  const ivAt     = inParty ? 72 : 54;

  const speciesId = u16(b, growthAt);
  const row = SPECIES[speciesId];
  const iv  = u32(b, ivAt);
  const isBadEgg = (b[0x13] & 1) !== 0;
  const isEgg    = (b[0x13] & 4) !== 0 || ((iv >>> 30) & 1) !== 0;
  if (!row || isBadEgg || isEgg) return null;

  let moveIds: number[];
  if (inParty) {
    moveIds = [44, 46, 48, 50].map(o => u16(b, o));
  } else {
    // Four 10-bit move IDs: three in a u32, the last in the following bytes.
    const packed = u32(b, 39);
    moveIds = [packed & 1023, (packed >>> 10) & 1023, (packed >>> 20) & 1023, (packed >>> 30) | (b[43] << 2)];
  }

  const personality = u32(b, 0);
  const [species, growth, [first, second, hidden], stats, types] = row;
  const normalAbility = (iv >>> 31) && hidden ? hidden : (personality & 1) && second ? second : first;
  const abilityId = rules ? abilityInSave(normalAbility, speciesId, u32(b, 4), rules) : normalAbility;
  const ivOf = (i: number) => (iv >>> (5 * i)) & 31;

  // Both records store stats as HP, Atk, Def, Speed, Sp. Atk, Sp. Def.
  return {
    id:      `rr-${personality.toString(16)}-${u32(b, 4).toString(16)}`,
    species,
    level:   inParty ? b[84] : levelFromExp(growth, u32(b, growthAt + 4)),
    nature:  NATURES[personality % 25],
    ability: ids.abilities[abilityId] || undefined,
    item:    ids.items[u16(b, growthAt + 2)] ?? '',
    moves:   moveIds.map(m => ids.moves[m] ?? '') as BoxMon['moves'],
    evs:     { hp: b[evAt], atk: b[evAt + 1], def: b[evAt + 2], spe: b[evAt + 3], spa: b[evAt + 4], spd: b[evAt + 5] },
    ivs:     { hp: ivOf(0), atk: ivOf(1), def: ivOf(2), spe: ivOf(3), spa: ivOf(4), spd: ivOf(5) },
    ...(stats ? { baseStats: { hp: stats[0], atk: stats[1], def: stats[2], spa: stats[3], spd: stats[4], spe: stats[5] } } : {}),
    ...(types ? { types } : {}),
  };
}

type MonReader = (hex: string) => BoxMon | null;
/** Reads one record the way this save's modes have it. `opponent` is the listed trainer it belongs to, if any. */
function readerFor(snap: MgbaSnapshot, ofTrainer = false, opponent?: ListedTrainer): MonReader {
  if (snap.game === 'emerald-imperium') {
    const rules = imperium.rulesOf(snap);
    // Its randomizer leaves the trainers' own abilities alone
    const own = rules && ofTrainer ? { ...rules, randomAbilities: false } : rules;
    return hex => imperium.decodeMon(hex, own);
  }
  const rules = abilityRules(snap, opponent);
  return hex => decodeMon(hex, rules);
}

/** Every Pokémon in the snapshot, party first. Clones get distinct ids. */
export function decodeSnapshot(snap: MgbaSnapshot): BoxMon[] {
  const seen = new Map<string, number>();
  const out: BoxMon[] = [];
  const read = readerFor(snap);
  for (const hex of [...(snap.party ?? []), ...(snap.boxes ?? [])]) {
    const mon = read(hex);
    if (!mon) continue;
    const n = (seen.get(mon.id) ?? 0) + 1;
    seen.set(mon.id, n);
    out.push(n === 1 ? mon : { ...mon, id: `${mon.id}-${n}` });
  }
  return out;
}

/** A Pokémon in the current battle, on the field or waiting. */
export interface Battler {
  slot:   number;   // position in the party
  mon:    BoxMon;
  hp:     number;
  maxHp:  number;
  status: NonNullable<CalcMon['status']>;
  boosts: NonNullable<CalcMon['boosts']>;
  calc?:  CalcMon;  // for the calculator, when it is known better than from `mon`
}

export interface SideEffects { reflect: boolean; lightScreen: boolean; tailwind: boolean }

export interface LiveBattle {
  game:         GameId;
  number:       number;    // the game's number for the trainer, 0 for a wild Pokémon
  locationId?:  string;    // only for trainers in the app's list
  trainerId?:   string;
  double:       boolean;
  team:         BoxMon[];  // the opponent's, as the game really made it
  active:       number;    // position in `team` of the Pokémon on the field
  ours:         Battler[];
  theirs:       Battler[];
  oursOut:      number[];  // slots on the field; empty while a replacement is chosen
  theirsOut:    number[];
  weather?:     CalcField['weather'];
  terrain?:     CalcField['terrain'];
  trickRoom:    boolean;
  ourSide:      SideEffects;
  theirSide:    SideEffects;
}

const TYPES: Record<number, string> = {
  0: 'Normal', 1: 'Fighting', 2: 'Flying', 3: 'Poison', 4: 'Ground', 5: 'Rock', 6: 'Bug', 7: 'Ghost', 8: 'Steel',
  10: 'Fire', 11: 'Water', 12: 'Grass', 13: 'Electric', 14: 'Psychic', 15: 'Ice', 16: 'Dragon', 17: 'Dark', 23: 'Fairy',
};
const TERRAINS = [undefined, 'Electric', 'Grassy', 'Misty', 'Psychic'] as const;
const BATTLER_BYTES = 88;

function weatherOf(bits: number): CalcField['weather'] {
  if (bits & 0x1000) return 'Heavy Rain';
  if (bits & 0x0800) return 'Harsh Sunshine';
  if (bits & 0x2000) return 'Strong Winds';
  if (bits & 0x0007) return 'Rain';
  if (bits & 0x0018) return 'Sand';
  if (bits & 0x0060) return 'Sun';
  if (bits & 0x0180) return 'Snow';
  return undefined;
}

export function statusOf(bits: number): Battler['status'] {
  if (bits & 0x07) return 'slp';
  if (bits & 0x80) return 'tox';
  if (bits & 0x08) return 'psn';
  if (bits & 0x10) return 'brn';
  if (bits & 0x20) return 'frz';
  if (bits & 0x40) return 'par';
  return '';
}

/** What the battle data says about a Pokémon on the field. */
export interface LiveMon {
  personality: number;
  trainer:     number;
  known:       boolean;   // its species is in our tables
  battler:     (mon: BoxMon) => Omit<Battler, 'slot'>;
}

function liveMon(live: Uint8Array): LiveMon {
  const row = SPECIES[u16(live, 0)];
  return {
    personality: u32(live, 0x48), trainer: u32(live, 0x54), known: row !== undefined,
    battler: mon => {
      const stage = (i: number) => live[0x18 + i] - 6;
      const [species, , , stats] = row!;
      return {
        hp: u16(live, 0x28), maxHp: u16(live, 0x2C), status: statusOf(u32(live, 0x4C)),
        boosts: { atk: stage(1), def: stage(2), spe: stage(3), spa: stage(4), spd: stage(5) },
        mon: {
          ...mon,
          species, level: live[0x2A],
          ability: ids.abilities[live[0x20]] || undefined,
          item:    ids.items[u16(live, 0x2E)] ?? '',
          moves:   [0, 1, 2, 3].map(i => ids.moves[u16(live, 0x0C + i * 2)] ?? '') as BoxMon['moves'],
          baseStats: stats ? { hp: stats[0], atk: stats[1], def: stats[2], spa: stats[3], spd: stats[4], spe: stats[5] } : undefined,
          types: [...new Set([live[0x21], live[0x22]])].map(t => TYPES[t]).filter(Boolean),
        },
      };
    },
  };
}

/** One party as it stands, with what the battle changed on the Pokémon in play. */
function decodeSide(party: string[], out: { slot: number; live: LiveMon }[], read: MonReader): Battler[] {
  const side: Battler[] = [];
  party.forEach((hex, slot) => {
    const mon = read(hex);
    if (!mon) return;
    const b = toBytes(hex);
    // Until a Pokémon is sent out, the battle data still describes an earlier one
    const live = out.find(o => o.slot === slot && o.live.personality === u32(b, 0) && o.live.trainer === u32(b, 4))?.live;
    side.push({ slot, ...(live?.known ? live.battler(mon) : { mon, hp: u16(b, 86), maxHp: u16(b, 88), status: statusOf(u32(b, 80)), boosts: {} }) });
  });
  return side;
}

/** Your party between battles. */
export const decodeParty = (snap: MgbaSnapshot): Battler[] => decodeSide(snap.party ?? [], [], readerFor(snap));

/** Whether Radical Red's Ability Randomizer applies to this trainer. Emerald Imperium's leaves trainers alone. */
export const abilitiesRandomized = (snap: MgbaSnapshot, trainer: number): boolean =>
  snap.game !== 'emerald-imperium' && !!abilityRules(snap, TRAINERS[trainer])?.randomized;

/** Weather, terrain and the rest of what a battle has on the field. */
export type FieldEffects = Pick<LiveBattle, 'weather' | 'terrain' | 'trickRoom' | 'ourSide' | 'theirSide'>;

function fieldEffects(battle: NonNullable<MgbaSnapshot['battle']>): FieldEffects {
  const sides = toBytes(battle.sides ?? '00000000');
  const tailwind = toBytes(battle.tailwind ?? '0000');
  const effects = (side: number): SideEffects => ({ reflect: (sides[side * 2] & 1) !== 0, lightScreen: (sides[side * 2] & 2) !== 0, tailwind: tailwind[side] > 0 });
  return {
    weather: battle.weather ? weatherOf(u16(toBytes(battle.weather), 0)) : undefined,
    terrain: TERRAINS[battle.terrain ?? 0],
    trickRoom: battle.trickRoom ?? false,
    ourSide: effects(0), theirSide: effects(1),
  };
}

/** The current battle, against a trainer or a wild Pokémon. */
export function decodeBattle(snap: MgbaSnapshot): LiveBattle | null {
  const battle = snap.battle;
  if (!battle) return null;
  const game   = snap.game ?? 'radical-red', isImperium = game === 'emerald-imperium';
  const listed = isImperium ? undefined : TRAINERS[battle.trainer];
  const [locationId, trainerId] = (isImperium ? imperium.TRAINERS[battle.trainer] : listed) ?? [];
  const read   = readerFor(snap, battle.trainer !== 0, listed);
  const team   = battle.party.map(read).filter((m): m is BoxMon => m !== null);
  if (!team.length) return null;

  const slots = toBytes(battle.slots ?? ''), mons = toBytes(battle.mons ?? '');
  // Battlers alternate: ours, theirs, our second, their second
  const size = isImperium ? imperium.BATTLER_BYTES : BATTLER_BYTES, readLive = isImperium ? imperium.liveMon : liveMon;
  const onField = (first: number) => [first, first + 2]
    .filter(i => (i < 2 || battle.double) && mons.length >= (i + 1) * size)
    .map(i => ({ slot: slots[i * 2], live: readLive(mons.subarray(i * size, (i + 1) * size)) }));
  const ourField = onField(0), theirField = onField(1);
  const ours   = decodeSide(snap.party ?? [], ourField, readerFor(snap));
  const theirs = decodeSide(battle.party, theirField, read);
  const standing = (side: Battler[], field: { slot: number }[]) =>
    [...new Set(field.map(f => f.slot))].filter(slot => side.some(m => m.slot === slot && m.hp > 0));

  return {
    game, number: battle.trainer, locationId, trainerId, double: battle.double,
    team, active: battle.active < team.length ? battle.active : 0,
    ours, theirs, oursOut: standing(ours, ourField), theirsOut: standing(theirs, theirField),
    ...(isImperium ? imperium.fieldEffects(battle) : fieldEffects(battle)),
  };
}

/**
 * Bring the box in line with the game.
 * - Pokémon added by hand are never touched.
 * - A synced Pokémon is rewritten only when its in-game data changes, so edits
 *   made in the app last until then.
 * - `gone` lists synced ids that may be removed.
 * Returns the same array when nothing changed.
 */
export function mergeBox(box: BoxMon[], game: BoxMon[], gone: ReadonlySet<string>, hidden: ReadonlySet<string>): BoxMon[] {
  const incoming = new Map(game.filter(m => !hidden.has(m.id)).map(m => [m.id, m]));
  let changed = false;
  const next: BoxMon[] = [];
  for (const mon of box) {
    const fresh = incoming.get(mon.id);
    incoming.delete(mon.id);
    if (mon.synced === undefined || (!fresh && !gone.has(mon.id))) { next.push(mon); continue; }
    if (!fresh) { changed = true; continue; }
    const synced = JSON.stringify(fresh);
    if (synced === mon.synced) { next.push(mon); continue; }
    next.push({ ...fresh, synced });
    changed = true;
  }
  for (const mon of incoming.values()) {
    next.push({ ...mon, synced: JSON.stringify(mon) });
    changed = true;
  }
  return changed ? next : box;
}
