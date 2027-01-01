import { useEffect, useRef, useState } from 'react';
import { decodeBattle, type LiveBattle, type MgbaSnapshot } from './decode';
import { getEmbeddedGame } from './embedded';

const POLL_MS = 400;

interface LiveGame {
  battle: LiveBattle | null;     // the current battle
  save:   MgbaSnapshot | null;   // the save as it is between battles
}
const NOTHING: LiveGame = { battle: null, save: null };

/** The game beside this page. Only works in the desktop app. */
export function useLiveGame(): LiveGame {
  const [live, setLive] = useState(NOTHING);
  const seen = useRef('');

  useEffect(() => {
    const game = getEmbeddedGame();
    if (!game) return;
    const poll = () => {
      const snap = game.snapshot();
      const playing = snap.ok && !!snap.party?.length;   // empty until a save is loaded
      const now = JSON.stringify(
        snap.ok && snap.battle ? [snap.battle, snap.party] :
        playing ? [snap.party, snap.progress, snap.flags, snap.starter, snap.difficulty] : null);
      if (now === seen.current) return;
      seen.current = now;
      setLive(snap.ok && snap.battle ? { battle: decodeBattle(snap), save: null } : playing ? { battle: null, save: snap } : NOTHING);
    };
    poll();
    const timer = setInterval(poll, POLL_MS);
    return () => clearInterval(timer);
  }, []);

  return live;
}
