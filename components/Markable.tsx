import { useEffect, useRef, useState, type ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import Sprite from './Sprite';

// Desktop app only: right-click a Pokémon to turn its picture black and white,
// to follow who is still standing.

/** Marks that last as long as the screen does; a new `scope` clears them. */
export function useMarks(scope: string) {
  const [state, setState] = useState({ scope, keys: [] as string[] });
  const keys = state.scope === scope ? state.keys : [];
  return { has: (key: string) => keys.includes(key), toggle: (key: string) => setState({ scope, keys: flip(keys, key) }) };
}

const flip = (keys: string[], key: string) => keys.includes(key) ? keys.filter(k => k !== key) : [...keys, key];

const STORE = 'marked-pokemon', CHANGED = 'marked-pokemon-changed';
function stored(): string[] {
  try { return JSON.parse(localStorage.getItem(STORE) ?? '[]'); } catch { return []; }
}

/** Forgets the marks on these Pokémon. */
export function unmark(ids: string[]) {
  try { localStorage.setItem(STORE, JSON.stringify(stored().filter(key => !ids.includes(key)))); } catch { /* the phone app has none */ }
}

/** Marks on your own Pokémon, by id: kept, and shared by the battle panel and the calculator. */
export function useMyMarks() {
  const [keys, setKeys] = useState<string[]>([]);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.addEventListener) return;   // the phone app
    const read = () => setKeys(stored());
    read();
    window.addEventListener('storage', read);   // changed in the other panel
    window.addEventListener(CHANGED, read);     // changed in this one
    return () => { window.removeEventListener('storage', read); window.removeEventListener(CHANGED, read); };
  }, []);
  return {
    has: (key: string) => keys.includes(key),
    toggle: (key: string) => {
      try { localStorage.setItem(STORE, JSON.stringify(flip(stored(), key))); } catch { return; }
      window.dispatchEvent(new Event(CHANGED));
    },
  };
}

/** Calls `onMark` on a right-click anywhere on its contents. */
export function Markable({ onMark, style, children }: { onMark?: () => void; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const ref = useRef<View>(null), latest = useRef(onMark);
  latest.current = onMark;
  const enabled = !!onMark;
  useEffect(() => {
    if (!enabled) return;
    const element = ref.current as unknown as HTMLElement;
    const mark = (event: Event) => { event.preventDefault(); event.stopPropagation(); latest.current?.(); };
    element.title = 'Right-click to mark as out';
    element.addEventListener('contextmenu', mark, true);
    return () => { element.title = ''; element.removeEventListener('contextmenu', mark, true); };
  }, [enabled]);
  return <View ref={ref} style={style}>{children}</View>;
}

export function MarkedSprite({ species, size, marked }: { species: string; size: number; marked: boolean }) {
  return <View style={marked ? { filter: 'grayscale(1) brightness(0.75)' } as object : null}><Sprite species={species} size={size} /></View>;
}
