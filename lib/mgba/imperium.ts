import ids from '../data/ei-ids.json';
import trainers from '../data/ei-trainers.json';
import type { CalcField } from '../calc';
import type { BoxMon } from '../myBox';
import { levelFromExp, NATURES, toBytes, u16, u32 } from './bytes';
import { statusOf, type FieldEffects, type LiveMon, type MgbaSnapshot, type SideEffects } from './decode';

// Emerald Imperium's engine (pokeemerald-expansion 1.10.0) stores a Pokémon in 80
// bytes: 32 in the open, then four encrypted blocks of 12 whose order depends on
// its personality. In the party 20 more follow, with the level and stats.

// Stats and types are only present where the calculator's own data differs from the ROM.
type SpeciesRow = [name: string, growth: number, abilities: number[], stats?: number[] | null, types?: string[]];
const SPECIES = ids.species as unknown as Record<string, SpeciesRow | undefined>;

/** Location and trainer id in emerald-imperium.json, by the game's own number. For a boss, also its place in the location. */
export const TRAINERS = trainers as unknown as Record<string, [location: string, trainer: string, boss?: number] | undefined>;

const PARTY_BYTES = 100, BOX_BYTES = 80;
export const BATTLER_BYTES = 96;

// Where the growth, moves, EVs and misc blocks are, by personality % 24
const BLOCK_ORDER = [
  '0123', '0132', '0213', '0312', '0231', '0321', '1023', '1032', '2013', '3012', '2031', '3021',
  '1203', '1302', '2103', '3102', '2301', '3201', '1230', '1320', '2130', '3120', '2310', '3210',
];

const baseStatsOf = (stats?: number[] | null) =>
  stats ? { hp: stats[0], atk: stats[1], def: stats[2], spa: stats[3], spd: stats[4], spe: stats[5] } : undefined;

/** The ability in a slot; an empty one falls back like the game does (GetAbilityBySpecies). */
function abilityIn(slot: number, [first, second, hidden]: number[]): number {
  return [first, second, hidden][slot] || first || second || hidden;
}

/** The modes a save can be in that change its Pokémon. */
export interface Rules {
  trainerId:       number;
  randomAbilities: boolean;
  noEvs:           boolean;   // Minimal Grinding Mode: EVs count for nothing, for either side
}

export const EASY = 1;
const FIRST_FLAG = 0x260, ABILITY_RANDOMIZER = 0x265, MINIMAL_GRINDING = 0x31a;

export function rulesOf(snap: MgbaSnapshot): Rules | undefined {
  if (!snap.trainer || !snap.flags) return undefined;
  const flags = toBytes(snap.flags);
  const flag = (n: number) => ((flags[(n - FIRST_FLAG) >> 3] >> (n & 7)) & 1) !== 0;
  return { trainerId: u32(toBytes(snap.trainer), 0), randomAbilities: flag(ABILITY_RANDOMIZER), noEvs: flag(MINIMAL_GRINDING) };
}

/**
 * The ability the randomizer puts in a slot (ROM code at 0x081eb67c): numbers from
 * an SFC32 generator seeded with the save, the species and the slot, until one
 * falls inside the list. It is the same every time.
 */
function randomAbility(species: number, slot: number, abilities: number[], trainerId: number): number {
  let filled = slot;
  while (filled > 0 && !abilities[filled]) filled--;
  if (!abilities[filled] && slot > 0) filled = slot;

  let a = (trainerId + 9) >>> 0, b = (species ^ trainerId) >>> 0, c = (species << 8 | filled) >>> 0, count = 17;
  const next = () => {
    const sum = (a + b + count) >>> 0;
    a = (b ^ (b >>> 9)) >>> 0;
    b = (c + (c << 3)) >>> 0;
    c = (((c >>> 11) | (c << 21)) + sum) >>> 0;
    count += 17;
    return sum;
  };
  for (let i = 0; i < 10; i++) next();
  let pick: number;
  do pick = next() & 0x1ff; while (pick >= ids.randomAbilities.length);
  return ids.randomAbilities[pick];
}

/** Decode one record, or return null for eggs, empty slots and unreadable data. */
export function decodeMon(hex: string, rules?: Rules): BoxMon | null {
  const b = toBytes(hex);
  if (b.length !== PARTY_BYTES && b.length !== BOX_BYTES) return null;
  const hasSpecies = (b[0x13] & 2) !== 0, isEggOrBad = (b[0x13] & 5) !== 0;
  if (!hasSpecies || isEggOrBad) return null;

  const personality = u32(b, 0), trainer = u32(b, 4);
  const open = new Uint8Array(48);
  let sum = 0;
  for (let i = 0; i < 48; i++) open[i] = b[32 + i] ^ b[i % 4] ^ b[4 + i % 4];
  for (let i = 0; i < 48; i += 2) sum += u16(open, i);
  if ((sum & 0xffff) !== u16(b, 0x1C)) return null;   // caught while the game was changing it

  const [growth, attacks, efforts, misc] = [...BLOCK_ORDER[personality % 24]].map(at => open.subarray(Number(at) * 12, Number(at) * 12 + 12));
  const speciesId = u16(growth, 0) & 0x7ff;
  const row = SPECIES[speciesId];
  if (!row) return null;
  const [species, rate, abilities, stats, types] = row;
  const iv = u32(misc, 4);
  if ((iv >>> 30) & 1) return null;   // an egg

  const moveIds = [0, 2, 4, 6].map(at => u16(attacks, at) & 0x7ff);
  // A Bottle Cap leaves the IV as it was and marks the stat as trained
  const trained = [attacks[7] & 0x40, attacks[7] & 0x80, ...[8, 9, 10, 11].map(at => attacks[at] & 0x80)];
  const ivOf = (i: number) => trained[i] ? 31 : (iv >>> (5 * i)) & 31;
  const baseStats = baseStatsOf(stats);
  const slot = (u32(misc, 8) >>> 29) & 3;
  const ability = rules?.randomAbilities ? randomAbility(speciesId, slot, abilities, rules.trainerId) : abilityIn(slot, abilities);

  return {
    id:      `ei-${personality.toString(16)}-${trainer.toString(16)}`,
    species,
    level:   b.length === PARTY_BYTES ? b[84] : levelFromExp(rate, u32(growth, 4) & 0x1fffff),
    // Mints change the nature that counts, stored as a difference from the original
    nature:  NATURES[(personality % 25) ^ (b[0x12] >> 3)] ?? NATURES[personality % 25],
    ability: ids.abilities[ability] || undefined,
    item:    ids.items[u16(growth, 2) & 0x3ff] ?? '',
    moves:   moveIds.map(m => ids.moves[m] ?? '') as BoxMon['moves'],
    evs:     rules?.noEvs ? { hp: 0, atk: 0, def: 0, spe: 0, spa: 0, spd: 0 } : { hp: efforts[0], atk: efforts[1], def: efforts[2], spe: efforts[3], spa: efforts[4], spd: efforts[5] },
    ivs:     { hp: ivOf(0), atk: ivOf(1), def: ivOf(2), spe: ivOf(3), spa: ivOf(4), spd: ivOf(5) },
    ...(baseStats ? { baseStats } : {}),
    ...(types ? { types } : {}),
  };
}

const TYPES = [undefined, 'Normal', 'Fighting', 'Flying', 'Poison', 'Ground', 'Rock', 'Bug', 'Ghost', 'Steel', undefined, 'Fire', 'Water', 'Grass', 'Electric', 'Psychic', 'Ice', 'Dragon', 'Dark', 'Fairy'];
const FROSTBITE = 0x1000;

export function liveMon(live: Uint8Array): LiveMon {
  const row = SPECIES[u16(live, 0)];
  return {
    personality: u32(live, 0x4C), trainer: u32(live, 0x58), known: row !== undefined,
    battler: mon => {
      const stage = (i: number) => live[0x18 + i] - 6;
      const status = u32(live, 0x50);
      return {
        hp: u16(live, 0x2A), maxHp: u16(live, 0x2E), status: status & FROSTBITE ? 'frz' : statusOf(status),
        boosts: { atk: stage(1), def: stage(2), spe: stage(3), spa: stage(4), spd: stage(5) },
        mon: {
          ...mon,
          species: row![0], level: live[0x2C],
          ability: ids.abilities[u16(live, 0x20)] || undefined,
          item:    ids.items[u16(live, 0x30)] ?? '',
          moves:   [0, 1, 2, 3].map(i => ids.moves[u16(live, 0x0C + i * 2)] ?? '') as BoxMon['moves'],
          baseStats: baseStatsOf(row![3]),
          types: [...new Set([live[0x22], live[0x23], live[0x24]])].map(t => TYPES[t]).filter((t): t is string => !!t),
        },
      };
    },
  };
}

function weatherOf(bits: number): CalcField['weather'] {
  if (bits & 0x0008) return 'Heavy Rain';
  if (bits & 0x0100) return 'Harsh Sunshine';
  if (bits & 0x0800) return 'Strong Winds';
  if (bits & 0x0007) return 'Rain';
  if (bits & 0x0030) return 'Sand';
  if (bits & 0x00C0) return 'Sun';
  if (bits & 0x0600) return 'Hail';
  if (bits & 0x3000) return 'Snow';
  return undefined;
}

function terrainOf(bits: number): CalcField['terrain'] {
  return bits & 0x40 ? 'Grassy' : bits & 0x80 ? 'Misty' : bits & 0x100 ? 'Electric' : bits & 0x200 ? 'Psychic' : undefined;
}

export function fieldEffects(battle: NonNullable<MgbaSnapshot['battle']>): FieldEffects {
  const field = u32(toBytes(battle.field ?? '00000000'), 0);
  const sides = toBytes(battle.sides ?? '0000000000000000');
  const effects = (side: number): SideEffects => {
    const bits = u32(sides, side * 4), veil = (bits & 0x800) !== 0;   // Aurora Veil does the work of both screens
    return { reflect: veil || (bits & 1) !== 0, lightScreen: veil || (bits & 2) !== 0, tailwind: (bits & 0x400) !== 0 };
  };
  return {
    weather: weatherOf(u16(toBytes(battle.weather ?? '0000'), 0)),
    terrain: terrainOf(field), trickRoom: (field & 2) !== 0,
    ourSide: effects(0), theirSide: effects(1),
  };
}
