import AsyncStorage from '@react-native-async-storage/async-storage';
import type { GameId } from './GameContext';
import { gameKey } from './gameKey';

const KEY = 'player_box_v1';

export interface BoxMon {
  id:      string;
  species: string;
  level:   number;
  nature:  string;
  ability?: string;
  item:    string;
  moves:   [string, string, string, string];
  evs:     { hp?: number; atk?: number; def?: number; spa?: number; spd?: number; spe?: number };
  ivs?:    { hp?: number; atk?: number; def?: number; spa?: number; spd?: number; spe?: number };
  // Set on Pokémon synced from the game when the ROM's data differs from the calculator's
  baseStats?: { hp: number; atk: number; def: number; spa: number; spd: number; spe: number };
  types?:     string[];
  synced?:    string;   // last in-game data; undefined for Pokémon added by hand
}

const newId = () => Math.random().toString(36).slice(2);

export function emptyBoxMon(): BoxMon {
  return {
    id:      newId(),
    species: '',
    level:   50,
    nature:  'Hardy',
    item:    '',
    moves:   ['', '', '', ''],
    evs:     {},
  };
}

// Module-level cache — survives component remounts, so loadBox never races with saveBox.
const _cache: Partial<Record<GameId, BoxMon[]>> = {};

async function read(game: GameId): Promise<BoxMon[] | null> {
  try {
    const raw = await AsyncStorage.getItem(gameKey(KEY, game));
    return raw ? (JSON.parse(raw) as BoxMon[]) : null;
  } catch {
    return [];
  }
}

export async function loadBox(game: GameId): Promise<BoxMon[]> {
  const cached = _cache[game];
  if (cached) return cached;
  let box = await read(game);
  if (!box && game !== 'radical-red') {
    // Both games used to share one box: start with what was added to it by hand
    box = ((await read('radical-red')) ?? []).filter(m => m.synced === undefined).map(m => ({ ...m, id: newId() }));
    await AsyncStorage.setItem(gameKey(KEY, game), JSON.stringify(box)).catch(() => {});
  }
  return _cache[game] ??= box ?? [];
}

export function saveBox(game: GameId, box: BoxMon[]): Promise<void> {
  _cache[game] = box;                                                  // update cache synchronously
  return AsyncStorage.setItem(gameKey(KEY, game), JSON.stringify(box));  // persist in background
}
