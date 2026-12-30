import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Markable, MarkedSprite } from './Markable';
import { bt, BAD, GOOD, MoveRow, TypePill, WARN } from './battle';
import type { CalcField, CalcMon, CalcResult } from '@/lib/calc';
import { useGame } from '@/lib/GameContext';
import { toMoveResult } from '@/lib/mgba/matchup';
import { colors } from '@/lib/theme';

// Parts of the calculator as the desktop app lays it out: results first, with
// everything editable folded away. The phone app has its own layout.

const BOOSTS = [['atk', 'Atk'], ['def', 'Def'], ['spa', 'SpA'], ['spd', 'SpD'], ['spe', 'Spe']] as const;
const STATUS = { brn: 'Burned', par: 'Paralyzed', psn: 'Poisoned', tox: 'Badly poisoned', frz: 'Frostbite', slp: 'Asleep' } as const;

function EditButton({ open, onPress, label }: { open: boolean; onPress: () => void; label: string }) {
  return (
    <TouchableOpacity
      onPress={onPress} style={[st.button, open && st.buttonOn]} activeOpacity={0.7}
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: open }}
    >
      <Text style={[st.buttonText, open && st.buttonTextOn]}>{open ? 'Done' : 'Edit'}</Text>
    </TouchableOpacity>
  );
}

/** The Pokémon being compared, as a summary. */
export function MonSummary({ mon, types, editing, onEdit, marked, onMark }: {
  mon: CalcMon; types: string[]; editing: boolean; onEdit: () => void; marked: boolean; onMark?: () => void;
}) {
  if (!mon.species.trim()) {
    return (
      <View style={[st.summary, bt.row]}>
        <Text style={[bt.muted, bt.grow]}>No Pokémon chosen yet.</Text>
        <EditButton open={editing} onPress={onEdit} label="Enter a Pokémon" />
      </View>
    );
  }
  const boosts = BOOSTS.filter(([stat]) => mon.boosts?.[stat]);
  const hurt   = mon.curHP !== undefined && mon.curHP < 100;
  return (
    <View style={[st.summary, st.fighter]}>
      <Markable onMark={onMark}><MarkedSprite species={mon.species} size={76} marked={marked} /></Markable>
      <View style={[bt.grow, st.lines]}>
        <View style={bt.row}>
          <Text style={[st.name, bt.grow]} numberOfLines={1}>{mon.species}</Text>
          <Text style={bt.muted}>Lv {mon.level}</Text>
          <EditButton open={editing} onPress={onEdit} label={`Edit ${mon.species}`} />
        </View>
        <View style={bt.tags}>{types.map(t => <TypePill key={t} type={t} />)}</View>
        <Text style={bt.muted} numberOfLines={1}>{[mon.ability && (mon.abilityIgnored ? `${mon.ability} (off)` : mon.ability), mon.item, mon.nature].filter(Boolean).join(' · ')}</Text>
        {(!!mon.status || hurt || boosts.length > 0) && (
          <View style={bt.tags}>
            {hurt && <Text style={bt.tag}>{Math.round(mon.curHP!)}% HP</Text>}
            {!!mon.status && <Text style={[bt.tag, { color: WARN }]}>{STATUS[mon.status]}</Text>}
            {boosts.map(([stat, label]) => {
              const n = mon.boosts![stat]!;
              return <Text key={stat} style={[bt.tag, { color: n > 0 ? GOOD : BAD }]}>{n > 0 ? '+' : '−'}{Math.abs(n)} {label}</Text>;
            })}
          </View>
        )}
      </View>
    </View>
  );
}

/** Four moves with their damage. Press a row for details, its name to change the move. */
export function MovesCard({ heading, slots, results, crits, target, selectedRow, onSelectRow, onOpenPicker, onToggleCrit }: {
  heading:      string;
  slots:        string[];
  results:      (CalcResult | null)[];
  crits:        boolean[];
  target:       CalcMon;
  selectedRow:  number | null;
  onSelectRow:  (row: number) => void;
  onOpenPicker: (row: number) => void;
  onToggleCrit: (row: number) => void;
}) {
  const { game } = useGame();
  return (
    <View style={[bt.card, bt.grow, st.moves]}>
      <Text style={[bt.heading, st.inset]} numberOfLines={1}>{heading}</Text>
      {slots.map((slot, i) => {
        const pick = (
          <TouchableOpacity onPress={() => onOpenPicker(i)} style={[bt.grow, st.pick]} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={slot ? `Change ${slot}` : 'Choose a move'}>
            <Text style={[bt.moveName, !slot && st.dim]} numberOfLines={1}>{slot || 'Choose a move'}</Text>
            <Ionicons name="chevron-down" size={10} color={colors.textDim} />
          </TouchableOpacity>
        );
        if (!slot) return <View key={i} style={[st.moveWrap, st.emptyMove]}>{pick}</View>;
        const result = results[i] ?? null;
        const move   = toMoveResult(game, slot, result, result ? result.defHp * (target.curHP ?? 100) / 100 : 0);
        return (
          <TouchableOpacity key={i} onPress={() => onSelectRow(i)} style={[st.moveWrap, selectedRow === i && st.moveOn]} activeOpacity={0.8}>
            <MoveRow move={move} name={<>
              {pick}
              {!move.isStatus && (
                <TouchableOpacity
                  onPress={() => onToggleCrit(i)} style={[st.crit, crits[i] && st.critOn]} activeOpacity={0.7}
                  accessibilityRole="button" accessibilityLabel={`${slot}: critical hit`} accessibilityState={{ selected: crits[i] }}
                >
                  <Text style={[st.critText, crits[i] && st.critTextOn]}>Crit</Text>
                </TouchableOpacity>
              )}
            </>} />
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

/** The selected move in full. */
export function ResultLine({ result }: { result: CalcResult }) {
  return (
    <View style={bt.card}>
      <Text style={st.desc} selectable>{result.desc}</Text>
      <Text style={bt.muted}>{result.damage[0]} to {result.damage[result.damage.length - 1]} of {result.defHp} HP</Text>
    </View>
  );
}

const FIELD_NAMES: Record<string, string> = {
  trickRoom: 'Trick Room', gravity: 'Gravity', wonderRoom: 'Wonder Room', magicRoom: 'Magic Room',
  tabletsOfRuin: 'Tablets of Ruin', vesselOfRuin: 'Vessel of Ruin', swordOfRuin: 'Sword of Ruin', beadsOfRuin: 'Beads of Ruin',
  SR: 'Stealth Rock',
};

/** What is set on the field, in words. */
function fieldTags(field: CalcField): string[] {
  const tags: string[] = [field.format ?? 'Singles'];
  if (field.weather) tags.push(field.weather);
  if (field.terrain) tags.push(`${field.terrain} Terrain`);
  for (const [key, value] of Object.entries(field)) {
    if (!value || ['format', 'weather', 'terrain', 'isCrit'].includes(key)) continue;
    const side = key.startsWith('atk') ? 'Your ' : key.startsWith('def') ? 'Their ' : '';
    const effect = side ? key.slice(3) : key;
    tags.push(side + (FIELD_NAMES[effect] ?? effect.replace(/([a-z])([A-Z])/g, '$1 $2')) + (typeof value === 'number' ? ` ×${value}` : ''));
  }
  return tags;
}

export function FieldSummary({ field, editing, onEdit }: { field: CalcField; editing: boolean; onEdit: () => void }) {
  return (
    <View style={[bt.card, bt.row]}>
      <Text style={bt.heading}>Field</Text>
      <View style={[bt.tags, bt.grow]}>{fieldTags(field).map(t => <Text key={t} style={bt.tag}>{t}</Text>)}</View>
      <EditButton open={editing} onPress={onEdit} label="Edit the field" />
    </View>
  );
}

const st = StyleSheet.create({
  summary:      { padding: 12 },
  fighter:      { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 116 },
  lines:        { gap: 6 },
  name:         { color: colors.text, fontSize: 18, fontWeight: '700' },
  dim:          { color: colors.textDim },

  button:       { height: 26, paddingHorizontal: 12, borderRadius: 8, justifyContent: 'center', backgroundColor: colors.bg },
  buttonOn:     { backgroundColor: colors.accent },
  buttonText:   { color: colors.text, fontSize: 12, fontWeight: '500' },
  buttonTextOn: { color: colors.bg },

  moves:        { paddingHorizontal: 6, gap: 4 },
  inset:        { paddingHorizontal: 6 },
  moveWrap:     { paddingHorizontal: 6, paddingVertical: 3, borderRadius: 8 },
  moveOn:       { backgroundColor: colors.surface },
  emptyMove:    { minHeight: 38, justifyContent: 'center' },
  pick:         { flexDirection: 'row', alignItems: 'center', gap: 4 },
  crit:         { height: 20, paddingHorizontal: 7, borderRadius: 6, justifyContent: 'center', borderWidth: 1, borderColor: colors.border },
  critOn:       { backgroundColor: colors.accent, borderColor: colors.accent },
  critText:     { color: colors.textDim, fontSize: 11 },
  critTextOn:   { color: colors.bg, fontWeight: '700' },
  desc:         { color: colors.text, fontSize: 13, lineHeight: 19 },
});
