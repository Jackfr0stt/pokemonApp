import { useEffect, useRef, useState } from 'react';
import { decodeBattle, type LiveBattle } from './decode';
import { getEmbeddedGame } from './embedded';

const POLL_MS = 400;

/** The battle in the game beside this page, or null. Only works in the desktop app. */
export function useLiveBattle(): LiveBattle | null {
  const [battle, setBattle] = useState<LiveBattle | null>(null);
  const seen = useRef('');

  useEffect(() => {
    const game = getEmbeddedGame();
    if (!game) return;
    const poll = () => {
      const snap = game.snapshot();
      const now  = JSON.stringify(snap.ok && snap.battle ? [snap.battle, snap.party] : null);
      if (now === seen.current) return;
      seen.current = now;
      setBattle(snap.ok ? decodeBattle(snap) : null);
    };
    poll();
    const timer = setInterval(poll, POLL_MS);
    return () => clearInterval(timer);
  }, []);

  return battle;
}
