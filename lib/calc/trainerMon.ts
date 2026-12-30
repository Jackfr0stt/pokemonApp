import AsyncStorage from '@react-native-async-storage/async-storage';
import type { GameId } from '../GameContext';
import { gameKey } from '../gameKey';
import type { Pokemon } from '../data';
import type { BoxMon } from '../myBox';
import { getMegaForm, getSpeciesAbility, isMegaStone, normalizeSpeciesName, type CalcMon } from './index';

const STATS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'] as const;
type Stats = NonNullable<CalcMon['baseStats']>;

const MAX_LEVEL_KEY = 'max_level_v1';

/** The player's highest level: the level cap of the game being followed, or as set in My Box (100 until then). */
export async function loadMaxLevel(game: GameId): Promise<number> {
  const read = (key: string) => AsyncStorage.getItem(key).catch(() => null);
  // Both games used to share one level
  const n = parseInt((await read(gameKey(MAX_LEVEL_KEY, game))) ?? (await read(MAX_LEVEL_KEY)) ?? '');
  return n >= 1 && n <= 100 ? n : 100;
}

export function saveMaxLevel(game: GameId, n: number): Promise<void> {
  return AsyncStorage.setItem(gameKey(MAX_LEVEL_KEY, game), String(n));
}

const LEVEL_CAP_KEY = 'level_cap_v1';

/**
 * Takes over the level cap read from the game. Only when it is another than last
 * time, so a level set by hand lasts until then. Says whether it was.
 */
export async function followLevelCap(game: GameId, cap: number): Promise<boolean> {
  const key = gameKey(LEVEL_CAP_KEY, game);
  if (await AsyncStorage.getItem(key).catch(() => null) === String(cap)) return false;
  await saveMaxLevel(game, cap);
  await AsyncStorage.setItem(key, String(cap));
  return true;
}

export const forgetLevelCap = (game: GameId) => AsyncStorage.removeItem(gameKey(LEVEL_CAP_KEY, game));

// Resolves trainer level strings like "Lv Scale -2 (25)" or "Highest Lv -1"
// against the player's current max level.
export function resolveLevel(level: Pokemon['level'], maxLevel: number): number {
  if (typeof level === 'number') return level;
  const s = String(level).trim();
  // EI: "Highest Lv", "Highest Lv -1", "Highest Lv -2", etc.
  const eiMatch = s.match(/^Highest\s+Lv(?:\s+(-\d+))?/i);
  if (eiMatch) return Math.max(1, maxLevel + (eiMatch[1] ? parseInt(eiMatch[1]) : 0));
  // RR: "Lv Scale Max (...)"
  if (/^Lv[l]?\s+Scale\s+Max/i.test(s)) return maxLevel;
  // RR: "Lv Scale -N", "Lv Scale -N (X)", "Lv Scale -N (X/Y)", "Lvl Scale -N"
  const rrMatch = s.match(/^Lv[l]?\s+Scale\s+(-\d+)/i);
  if (rrMatch) return Math.max(1, maxLevel + parseInt(rrMatch[1]));
  const parsed = parseInt(s);
  return isNaN(parsed) ? maxLevel : parsed;
}

// Spellings in the trainer docs that the calculator would not recognise
const ABILITY_TYPOS: Record<string, string> = {
  'Aerialate':           'Aerilate',
  'Intimiate':           'Intimidate',
  'ORAORAORAORA':        'ORAORAORAORA!',
  "Emperor's Prescence": "Emperor's Presence",
};

/**
 * The docs list Megas as "before/after" or "before -> after". Trainers Mega
 * Evolve straight away, so the last one counts.
 */
function parseAbility(raw: string | null | undefined): string | undefined {
  const name = raw?.split(/\/|->/).pop()?.trim();
  return name ? ABILITY_TYPOS[name] ?? name : undefined;
}

const baseName = (species: string) => normalizeSpeciesName(species).split('-')[0].toLowerCase();

/**
 * The team a listed trainer is really using. The list is right for the default
 * game, but randomizers and other difficulty modes change teams, so a listed
 * Pokémon is only kept (with its real level) when the game has the same one.
 */
export function liveTeam(game: GameId, listed: Pokemon[], live: BoxMon[]): Pokemon[] {
  const left = [...listed];
  return live.map(mon => {
    const i = left.findIndex(p => baseName(p.species) === baseName(mon.species)
      && mon.moves.filter(Boolean).every(m => p.moves.includes(m)));
    const same = i >= 0 ? left.splice(i, 1)[0] : undefined;
    const isMega = !!mon.item && isMegaStone(mon.item);
    // Emerald Imperium has a mode without EVs, so there the game's own say wins over the list's
    const spread = game === 'emerald-imperium' ? { evs: mon.evs, ivs: mon.ivs ?? same?.ivs ?? {}, nature: mon.nature } : {};
    if (same) return { ...same, ...spread, level: mon.level, ability: isMega ? same.ability : mon.ability ?? same.ability };
    return {
      species: mon.species, level: mon.level, nature: mon.nature,
      // Trainers Mega Evolve straight away, and a Mega has its own ability
      ability: (isMega ? getSpeciesAbility(game, getMegaForm(game, mon.species, mon.item)) : mon.ability) ?? null,
      item: mon.item || null, moves: mon.moves.filter(Boolean),
      stats: isMega ? {} : mon.baseStats ?? {}, ivs: mon.ivs ?? {}, evs: mon.evs, speedStat: null,
      ...(mon.types && !isMega ? { types: mon.types } : {}),
    };
  });
}

/** A trainer's Pokémon as the calculator needs it, Mega Evolved if it holds its stone. */
export function trainerMonToCalcMon(game: GameId, mon: Pokemon, level: number): CalcMon {
  const fill = (from: Partial<Record<keyof Stats, number | null>> | null | undefined, missing: number) =>
    Object.fromEntries(STATS.map(s => [s, from?.[s] ?? missing])) as Stats;

  const ivs       = fill(mon.ivs, 31);
  const baseStats = STATS.every(s => mon.stats?.[s] != null) ? fill(mon.stats, 0) : undefined;
  const ability   = parseAbility(mon.ability);

  return {
    species: getMegaForm(game, mon.species, mon.item, baseStats),
    level,
    nature:  mon.nature && mon.nature !== 'Random' ? mon.nature : 'Hardy',   // neutral when unknown
    evs:     fill(mon.evs, 0),
    ivs:     STATS.every(s => ivs[s] === 31) ? undefined : ivs,
    ...(ability   ? { ability }        : {}),
    ...(mon.item  ? { item: mon.item } : {}),
    ...(baseStats ? { baseStats }      : {}),
    ...(mon.types ? { types: mon.types } : {}),
  };
}
