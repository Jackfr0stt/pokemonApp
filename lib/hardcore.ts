import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import type { GameId } from './GameContext';

// Whether the Radical Red save being followed is in Hardcore Mode, where most
// trainers have other teams. Remembered, so the list is right before the save loads.

const KEY = 'rr_hardcore_v1';
let hardcore = false;
let known = false;   // the game has been read, so what was stored no longer matters
const listeners = new Set<() => void>();

function set(on: boolean) {
  if (hardcore === on) return;
  hardcore = on;
  listeners.forEach(tell => tell());
}

AsyncStorage.getItem(KEY).then(raw => { if (!known) set(raw === '1'); }).catch(() => {});

export function saveHardcore(on: boolean) {
  if (known && hardcore === on) return;
  known = true;
  set(on);
  AsyncStorage.setItem(KEY, on ? '1' : '0').catch(() => {});
}

const subscribe = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; };
const read = () => hardcore;

export function useHardcore(game: GameId): boolean {
  return useSyncExternalStore(subscribe, read, () => false) && game === 'radical-red';
}
