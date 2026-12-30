import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { BoxMon } from '../myBox';
import { saveMode } from '../gameMode';
import { decodeBattle, decodeSnapshot, modeOf, type LiveBattle, type MgbaSnapshot } from './decode';
import { getEmbeddedGame } from './embedded';
import { levelCapOf } from './levelCap';

const KEY          = 'mgba_sync_v1';
const DEFAULT_PORT = 8888;
const POLL_MS      = 3000;
const EMBEDDED_POLL_MS = 1000;  // reading the game beside the app costs almost nothing
const TIMEOUT_MS   = 4000;
// A Pokémon being carried between boxes is briefly in neither, so wait before
// treating it as released.
const GONE_AFTER_MS = 30000;

export type SyncStatus = 'off' | 'connecting' | 'synced' | 'no-save' | 'no-game' | 'wrong-game' | 'unreachable';

interface Config { host: string; enabled: boolean; hidden: string[] }

/** "192.168.1.20", "192.168.1.20:9000" and "http://192.168.1.20/" all work. */
export function syncUrl(host: string): string | null {
  const m = host.trim().replace(/^http:\/\//i, '').replace(/\/.*$/, '').match(/^([a-z0-9.-]+)(?::(\d{1,5}))?$/i);
  return m ? `http://${m[1]}:${m[2] ?? DEFAULT_PORT}/box` : null;
}

async function fetchSnapshot(url: string): Promise<MgbaSnapshot> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: abort.signal });
    return await res.json() as MgbaSnapshot;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Polls the mGBA script while enabled, or the game beside it in the desktop app. `onSnapshot` gets the Pokémon in the
 * game, the synced ids that have been gone long enough to remove, and the ids
 * the user deleted from the box. `onBattle` gets the current battle, or null,
 * and `onLevelCap` the cap the save has reached.
 */
export function useMgbaSync(
  active: boolean,
  onSnapshot: (game: BoxMon[], gone: ReadonlySet<string>, hidden: ReadonlySet<string>) => void,
  getSyncedIds: () => string[],
  onBattle: (battle: LiveBattle | null) => void,
  onLevelCap: (cap: number) => void,
) {
  const [config, setConfig] = useState<Config>({ host: '', enabled: false, hidden: [] });
  const [status, setStatus] = useState<SyncStatus>('off');
  const [count,  setCount]  = useState(0);
  const [embedded] = useState(getEmbeddedGame);

  const hidden = useRef<Set<string>>(new Set());
  const latest = useRef({ onSnapshot, getSyncedIds, onBattle, onLevelCap });
  latest.current = { onSnapshot, getSyncedIds, onBattle, onLevelCap };

  useEffect(() => {
    AsyncStorage.getItem(KEY).then(raw => {
      if (!raw) return;
      const saved = JSON.parse(raw) as Config;
      hidden.current = new Set(saved.hidden);
      setConfig(saved);
    }).catch(() => {});
  }, []);

  const update = useCallback((next: Config) => {
    hidden.current = new Set(next.hidden);
    setConfig(next);
    AsyncStorage.setItem(KEY, JSON.stringify(next));
  }, []);

  const { host, enabled } = config;
  useEffect(() => {
    const url = syncUrl(host);
    if (!active || (!embedded && (!enabled || !url))) { setStatus('off'); return; }

    const interval = embedded ? EMBEDDED_POLL_MS : POLL_MS;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const missing = new Map<string, number>();
    setStatus('connecting');

    async function poll() {
      try {
        const snap = embedded ? embedded.snapshot() : await fetchSnapshot(url!);
        if (stopped) return;
        if (!snap.ok) {
          setStatus(snap.error === 'wrong-game' ? 'wrong-game' : 'no-game');
        } else if (!snap.party?.length) {
          setStatus('no-save');
        } else {
          const mode = modeOf(snap);
          if (mode !== undefined) saveMode(snap.game ?? 'radical-red', mode);
          const cap = levelCapOf(snap);
          if (cap !== undefined) latest.current.onLevelCap(cap);
          const game  = decodeSnapshot(snap);
          const there = new Set(game.map(m => m.id));
          const gone  = new Set<string>();
          for (const id of latest.current.getSyncedIds()) {
            const n = there.has(id) ? 0 : (missing.get(id) ?? 0) + 1;
            missing.set(id, n);
            if (n * interval >= GONE_AFTER_MS) gone.add(id);
          }
          latest.current.onSnapshot(game, gone, hidden.current);
          latest.current.onBattle(decodeBattle(snap));
          setCount(game.length);
          setStatus('synced');
        }
      } catch {
        if (!stopped) setStatus('unreachable');
      }
      if (!stopped) timer = setTimeout(poll, interval);
    }
    poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [active, host, enabled, embedded]);

  return {
    host, enabled, status, count, embedded: embedded !== null,
    connect:    (newHost: string) => update({ host: newHost.trim(), enabled: true, hidden: [] }),
    disconnect: () => update({ ...config, enabled: false }),
    /** Keep a synced Pokémon the user deleted from coming back. */
    hide:       (id: string) => update({ ...config, hidden: [...config.hidden, id] }),
  };
}
