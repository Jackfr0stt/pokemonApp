import { Platform } from 'react-native';
import type { MgbaSnapshot } from './decode';

/**
 * In the desktop app this page sits next to the game, whose window offers
 * `embeddedGame` (desktop/play/play.js). Null everywhere else.
 */
export function getEmbeddedGame(): { snapshot(): MgbaSnapshot } | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || window.parent === window) return null;
  try {
    return (window.parent as unknown as { embeddedGame?: { snapshot(): MgbaSnapshot } }).embeddedGame ?? null;
  } catch {
    return null; // framed by another site
  }
}
