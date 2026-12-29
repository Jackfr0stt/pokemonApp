import type { ReactNode } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { MoveResult } from '@/lib/mgba/matchup';
import { colors, font } from '@/lib/theme';
import { resolveTrainerSprite } from '@/lib/trainerSpriteMap';

// Shared by the desktop app's battle panel (app/live.tsx) and calculator (app/(tabs)/calc.tsx)

export const GOOD = '#4fdc8c', WARN = colors.accent, BAD = '#ff7a85';

// The darker type colours disappear on this background
const TYPE_COLORS: Record<string, string> = {
  ...colors.types, dark: '#9a8bb0', ghost: '#8494ee', dragon: '#4a9cf5', steel: '#83bccf', fighting: '#f2607f', bug: '#b9cb35', normal: '#bfc2cc',
};
export const typeColor = (type?: string | null) => TYPE_COLORS[type?.toLowerCase() ?? ''] ?? colors.border;

/** The background for a card about a Pokémon: a wash of its own type colours. */
export function wash(types: string[]): object | null {
  const [first, second = first] = types.map(typeColor);
  return first ? { backgroundImage: `linear-gradient(100deg, ${first}66, ${second}1f 75%)` } : null;
}

/** The trainer, large and faint behind the contents of a card. The card must hide its overflow. */
export function TrainerMark({ name }: { name: string | null | undefined }) {
  const source = resolveTrainerSprite(name ?? null);
  if (source === null) return null;
  return (
    <View style={bt.mark} pointerEvents="none" aria-hidden>
      <Image source={source} style={[bt.markImage, { imageRendering: 'pixelated' } as object]} resizeMode="contain" />
    </View>
  );
}

export function TypePill({ type }: { type: string | null }) {
  return <View style={[bt.type, { backgroundColor: typeColor(type) }]}><Text style={bt.typeName} numberOfLines={1}>{type ?? '—'}</Text></View>;
}

function verdict(move: MoveResult): { text: string; color: string } {
  if (move.isStatus) return { text: 'Status', color: colors.textDim };
  if (move.varies) return { text: 'Varies', color: colors.textDim };
  if (move.hits === null) return { text: 'No damage', color: colors.textDim };
  if (move.koChance >= 1) return { text: 'KO', color: WARN };
  if (move.koChance > 0) return { text: `${Math.max(1, Math.round(move.koChance * 100))}% KO`, color: WARN };
  return { text: `${move.hits}HKO`, color: colors.textMuted };
}

/** One move with its damage. `name` replaces the plain name, e.g. with a button. */
export function MoveRow({ move, name }: { move: MoveResult; name?: ReactNode }) {
  const v = verdict(move), color = typeColor(move.type);
  return (
    <View style={bt.move}>
      <TypePill type={move.type} />
      <View style={bt.grow}>
        <View style={bt.row}>
          {name ?? <Text style={[bt.moveName, bt.grow]} numberOfLines={1}>{move.name}</Text>}
          {move.hits !== null && <Text style={bt.range}>{Math.round(move.min)}–{Math.round(move.max)}%</Text>}
          <Text style={[bt.verdict, { color: v.color }]}>{v.text}</Text>
        </View>
        {move.hits !== null && (
          <View style={bt.track}>
            <View style={[bt.fill, { width: `${Math.min(100, move.max)}%`, backgroundColor: color, opacity: 0.4 }]} />
            <View style={[bt.fill, { width: `${Math.min(100, move.min)}%`, backgroundColor: color }]} />
          </View>
        )}
      </View>
    </View>
  );
}

/** Who moves first, as a coloured bar. `names` says it by Pokémon, where the sides can be swapped. */
export function SpeedLine({ mine, theirs, first, trickRoom, names, onSwap }: {
  mine: number; theirs: number; first: 'me' | 'them' | 'tie'; trickRoom: boolean;
  names?: [mine: string, theirs: string]; onSwap?: () => void;
}) {
  const order =
    first === 'tie' ? { text: 'Speed tie', color: WARN } :
    first === 'me'  ? { text: names ? `${names[0]} moves first` : 'You move first', color: GOOD } :
                      { text: names ? `${names[1]} moves first` : 'They move first', color: BAD };
  return (
    <View style={[bt.order, { backgroundColor: order.color }]}>
      <Ionicons name="flash" size={14} color={colors.bg} />
      <Text style={bt.orderText}>{order.text}</Text>
      <Text style={[bt.speeds, bt.grow]} numberOfLines={1}>{mine} to {theirs}{trickRoom ? ', reversed by Trick Room' : ''}</Text>
      {onSwap && (
        <TouchableOpacity onPress={onSwap} style={bt.swap} activeOpacity={0.7} accessibilityRole="button">
          <Ionicons name="swap-horizontal" size={14} color={colors.bg} />
          <Text style={bt.speeds}>Swap sides</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

export const bt = StyleSheet.create({
  grow:      { flex: 1, minWidth: 0 },
  row:       { flexDirection: 'row', alignItems: 'center', gap: 8 },
  card:      { backgroundColor: colors.card, borderRadius: 12, padding: 12, gap: 8, overflow: 'hidden' },
  heading:   { color: colors.text, fontSize: 14, fontWeight: font.bold },
  name:      { color: colors.text, fontSize: 15, fontWeight: font.bold },
  muted:     { color: '#d3d6f0', fontSize: 12 },

  tags:      { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tag:       { color: colors.text, fontSize: 12, backgroundColor: colors.bg, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2, overflow: 'hidden' },

  track:     { height: 6, borderRadius: 3, backgroundColor: colors.bg, overflow: 'hidden', marginVertical: 4 },
  fill:      { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 3 },

  mark:      { position: 'absolute', top: 0, right: 0, bottom: 0, width: 190, opacity: 0.3, overflow: 'hidden' },
  markImage: { position: 'absolute', top: -6, right: -14, width: 190, height: 190 },

  move:      { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 32 },
  type:      { width: 58, height: 20, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  typeName:  { color: colors.bg, fontSize: 11, fontWeight: font.bold },
  moveName:  { color: colors.text, fontSize: 14 },
  range:     { color: colors.text, fontSize: 14, fontWeight: font.bold, fontVariant: ['tabular-nums'] },
  verdict:   { fontSize: 12, width: 66, textAlign: 'right' },

  order:     { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, minHeight: 34, borderRadius: 12 },
  orderText: { color: colors.bg, fontSize: 14, fontWeight: font.bold },
  speeds:    { color: colors.bg, fontSize: 12 },
  swap:      { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, height: 26, borderRadius: 8, backgroundColor: 'rgba(16,18,42,0.16)' },
});
