import { Platform } from 'react-native';
import type { GameId } from '../GameContext';
import type { MgbaSnapshot } from './decode';

interface EmbeddedGame {
  id?: GameId;   // the game chosen on the start screen, if any
  snapshot(): MgbaSnapshot;
}

/**
 * In the desktop app this page sits next to the game, whose window offers
 * `embeddedGame` (desktop/play/play.js). Null everywhere else.
 */
export function getEmbeddedGame(): EmbeddedGame | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || window.parent === window) return null;
  try {
    return (window.parent as unknown as { embeddedGame?: EmbeddedGame }).embeddedGame ?? null;
  } catch {
    return null; // framed by another site
  }
}
