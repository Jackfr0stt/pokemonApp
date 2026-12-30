import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import type { GameId } from './GameContext';

// The modes of the save being followed that change the trainers: Hardcore Mode in
// Radical Red, where most have other teams; in Emerald Imperium Easy Mode, where
// bosses are 2 levels lower, and Minimal Grinding Mode, where EVs count for nothing.
// Remembered, so the list is right before the save loads.

export type GameMode = '' | 'hardcore' | 'easy' | 'no-evs' | 'easy+no-evs';

const NAMES: Record<GameMode, string> = {
  '': '', hardcore: 'Hardcore Mode', easy: 'Easy Mode', 'no-evs': 'Minimal Grinding Mode', 'easy+no-evs': 'Easy Mode + Minimal Grinding Mode',
};
export const modeName = (mode: GameMode) => NAMES[mode];

export const imperiumMode = (easy: boolean, noEvs: boolean): GameMode =>
  easy ? (noEvs ? 'easy+no-evs' : 'easy') : noEvs ? 'no-evs' : '';

const HARDCORE_KEY = 'rr_hardcore_v1', IMPERIUM_KEY = 'ei_mode_v1';
const modes: Record<GameId, GameMode> = { 'radical-red': '', 'emerald-imperium': '' };
const known = new Set<GameId>();   // the game has been read, so what was stored no longer matters
const listeners = new Set<() => void>();

function set(game: GameId, mode: GameMode) {
  if (modes[game] === mode) return;
  modes[game] = mode;
  listeners.forEach(tell => tell());
}

const restore = (game: GameId, key: string, read: (raw: string | null) => GameMode) =>
  AsyncStorage.getItem(key).then(raw => { if (!known.has(game)) set(game, read(raw)); }).catch(() => {});
restore('radical-red', HARDCORE_KEY, raw => raw === '1' ? 'hardcore' : '');
restore('emerald-imperium', IMPERIUM_KEY, raw => raw && raw !== 'hardcore' && raw in NAMES ? raw as GameMode : '');

export function saveMode(game: GameId, mode: GameMode) {
  if (known.has(game) && modes[game] === mode) return;
  known.add(game);
  set(game, mode);
  (game === 'radical-red'
    ? AsyncStorage.setItem(HARDCORE_KEY, mode === 'hardcore' ? '1' : '0')
    : AsyncStorage.setItem(IMPERIUM_KEY, mode)).catch(() => {});
}

const subscribe = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; };

export function useGameMode(game: GameId): GameMode {
  return useSyncExternalStore(subscribe, () => modes[game], () => '');
}
