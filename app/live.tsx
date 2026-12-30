import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BAD, bt, GOOD, MoveRow, SpeedLine, TrainerMark, WARN, wash } from '@/components/battle';
import { Markable, MarkedSprite, useMarks, useMyMarks } from '@/components/Markable';
import { getTrainer } from '@/lib/data';
import type { Battler, LiveBattle } from '@/lib/mgba/decode';
import { getSpeciesTypes } from '@/lib/calc';
import { useGame } from '@/lib/GameContext';
import { matchup, type MoveResult } from '@/lib/mgba/matchup';
import { useLiveBattle } from '@/lib/mgba/useLiveBattle';
import { colors, font } from '@/lib/theme';

// The desktop app's battle panel: the fight in the game beside it, kept up to date.

const typesOf = (b: Battler) => b.mon.types?.length ? b.mon.types : getSpeciesTypes(b.mon.species);
const STAT_NAMES = { atk: 'Atk', def: 'Def', spa: 'SpA', spd: 'SpD', spe: 'Spe' } as const;
const STATUS_NAMES = { brn: 'Burned', par: 'Paralyzed', psn: 'Poisoned', tox: 'Badly poisoned', frz: 'Frostbite', slp: 'Asleep' } as const;

const nameOf = (b: Battler) => b.mon.species;
const percentLeft = (b: Battler) => b.maxHp ? b.hp / b.maxHp * 100 : 0;

const trainerName = (battle: LiveBattle) =>
  battle.locationId && battle.trainerId ? getTrainer('radical-red', battle.locationId, battle.trainerId)?.name : null;

function title(battle: LiveBattle): string {
  if (!battle.number) return battle.theirs.length > 1 ? 'Wild battle' : `Wild ${battle.theirs[0] ? nameOf(battle.theirs[0]) : 'battle'}`;
  return trainerName(battle)?.replace(/\s*\(.*$/, '') || 'Trainer battle';
}

function conditions(battle: LiveBattle): string[] {
  const effects = (s: LiveBattle['ourSide'], whose: string) => [s.reflect && `${whose} Reflect`, s.lightScreen && `${whose} Light Screen`, s.tailwind && `${whose} Tailwind`];
  return [
    battle.double && 'Doubles', battle.weather, battle.terrain && `${battle.terrain} Terrain`, battle.trickRoom && 'Trick Room',
    ...effects(battle.ourSide, 'Your'), ...effects(battle.theirSide, 'Their'),
  ].filter((c): c is string => !!c);
}

function HpBar({ battler, small }: { battler: Battler; small?: boolean }) {
  const left = percentLeft(battler);
  return (
    <View style={[bt.track, small && st.smallTrack]}>
      <View style={[bt.fill, { width: `${left}%`, backgroundColor: left > 50 ? GOOD : left > 20 ? WARN : BAD }]} />
    </View>
  );
}

interface Marks { has: (b: Battler) => boolean; toggle: (b: Battler) => void }

function Fighter({ battler, label, benched, marks }: { battler: Battler; label: string; benched: boolean; marks: Marks }) {
  const boosts = (Object.keys(STAT_NAMES) as (keyof typeof STAT_NAMES)[]).filter(s => battler.boosts[s]);
  const notes = [battler.mon.ability, battler.mon.item].filter(Boolean).join(' · ');
  return (
    <View style={st.fighter}>
      <Markable onMark={() => marks.toggle(battler)}>
        <MarkedSprite species={battler.mon.species} size={56} marked={battler.hp === 0 || marks.has(battler)} />
      </Markable>
      <View style={bt.grow}>
        <View style={bt.row}>
          <Text style={[bt.name, bt.grow]} numberOfLines={1} accessibilityLabel={`${label}: ${nameOf(battler)}`}>{nameOf(battler)}</Text>
          {benched && <Text style={bt.muted}>Not on the field</Text>}
          <Text style={bt.muted}>Lv {battler.mon.level}</Text>
        </View>
        <HpBar battler={battler} />
        <View style={bt.row}>
          <Text style={[bt.muted, bt.grow]} numberOfLines={1}>{notes}</Text>
          <Text style={bt.muted}>{battler.hp}/{battler.maxHp}</Text>
        </View>
        {(battler.status !== '' || boosts.length > 0) && (
          <View style={bt.tags}>
            {battler.status !== '' && <Text style={[bt.tag, { color: WARN }]}>{STATUS_NAMES[battler.status]}</Text>}
            {boosts.map(s => {
              const n = battler.boosts[s]!;
              return <Text key={s} style={[bt.tag, { color: n > 0 ? GOOD : BAD }]}>{n > 0 ? '+' : '−'}{Math.abs(n)} {STAT_NAMES[s]}</Text>;
            })}
          </View>
        )}
      </View>
    </View>
  );
}

/** The rest of one side. Those on the field are outlined; clicking one compares with it. */
function Team({ side, out, onSelect, marks }: { side: Battler[]; out: number[]; onSelect: (slot: number) => void; marks: Marks }) {
  return (
    <View style={st.team}>
      {side.map(b => {
        const fainted = b.hp === 0, onField = out.includes(b.slot);
        return (
          <Markable key={b.slot} onMark={() => marks.toggle(b)} style={st.place}><Pressable
            onPress={() => onSelect(b.slot)} disabled={fainted}
            style={state => [st.member, (state as { hovered?: boolean }).hovered && st.memberOver, onField && st.onField, fainted && st.fainted]}
            accessibilityRole="button"
            accessibilityLabel={`Compare with ${nameOf(b)}${fainted ? ', fainted' : marks.has(b) ? ', marked as out' : onField ? ', on the field' : ''}`}
          >
            <MarkedSprite species={b.mon.species} size={36} marked={fainted || marks.has(b)} />
            <Text style={st.memberName} numberOfLines={1}>{nameOf(b)}</Text>
            <HpBar battler={b} small />
          </Pressable></Markable>
        );
      })}
    </View>
  );
}

function Moves({ moves, heading }: { moves: MoveResult[]; heading: string }) {
  return (
    <View style={bt.card}>
      <Text style={bt.heading} numberOfLines={1}>{heading}</Text>
      {moves.map((m, i) => <MoveRow key={`${m.name}-${i}`} move={m} />)}
    </View>
  );
}

/**
 * Who is being looked at on one side, and the rest. It is the one on the field,
 * or the next in line, until another is clicked; the two then trade places, so
 * the others stay put. A switch in the game resets it.
 */
function useSide(side: Battler[], out: number[]) {
  const [picked, setPicked] = useState<number | null>(null);
  const key = out.join();
  useEffect(() => setPicked(null), [key]);
  const usual   = side.find(b => b.slot === out[0]) ?? side.find(b => b.hp > 0) ?? side[0];
  const current = side.find(b => b.slot === picked && b.hp > 0) ?? usual;
  const rest    = side.filter(b => b !== usual).map(b => b === current ? usual : b);
  return { current, rest, select: setPicked, benched: !!current && out.length > 0 && !out.includes(current.slot) };
}

function Fight({ battle }: { battle: LiveBattle }) {
  const our = useSide(battle.ours, battle.oursOut), their = useSide(battle.theirs, battle.theirsOut);
  const mine = our.current, theirs = their.current;
  const foes = useMarks('fight'), own = useMyMarks();
  const theirMarks: Marks = { has: b => foes.has(String(b.slot)), toggle: b => foes.toggle(String(b.slot)) };
  const myMarks: Marks    = { has: b => own.has(b.mon.id), toggle: b => own.toggle(b.mon.id) };
  const result = useMemo(() => mine && theirs ? matchup(battle, mine, theirs) : null, [battle, mine, theirs]);
  if (!result) return null;

  return (
    <>
      <View style={[bt.card, wash(typesOf(theirs))]}>
        <TrainerMark name={trainerName(battle)} />
        <View style={[bt.row, st.wrap]}>
          <Text style={[st.title, st.push]} numberOfLines={1}>{title(battle)}</Text>
          {conditions(battle).map(c => <Text key={c} style={bt.tag}>{c}</Text>)}
        </View>
        {their.rest.length > 0 && <Team side={their.rest} out={battle.theirsOut} onSelect={their.select} marks={theirMarks} />}
        <Fighter battler={theirs} label="Opponent" benched={their.benched} marks={theirMarks} />
      </View>

      <View style={[bt.card, wash(typesOf(mine))]}>
        {our.rest.length > 0 && <Team side={our.rest} out={battle.oursOut} onSelect={our.select} marks={myMarks} />}
        <Fighter battler={mine} label="Yours" benched={our.benched} marks={myMarks} />
      </View>

      <SpeedLine mine={result.mySpeed} theirs={result.theirSpeed} first={result.first} trickRoom={battle.trickRoom} />

      <Moves moves={result.mine} heading={`${nameOf(mine)} attacks`} />
      <Moves moves={result.theirs} heading={`${nameOf(theirs)} attacks`} />
    </>
  );
}

export default function LiveScreen() {
  const battle = useLiveBattle();
  const { game } = useGame();
  return (
    <ScrollView style={st.screen} contentContainerStyle={st.content}>
      {battle ? <Fight key={battle.number} battle={battle} /> : (
        <View style={st.empty}>
          <Text style={st.title}>{game === 'radical-red' ? 'No battle right now' : 'Radical Red only'}</Text>
          <Text style={[bt.muted, st.center]}>
            {game === 'radical-red'
              ? 'This panel fills in by itself when a fight starts.'
              : 'This panel cannot follow Emerald Imperium yet. The calculator has its trainers and Pokémon.'}
          </Text>
        </View>
      )}
    </ScrollView>
  );
}

const st = StyleSheet.create({
  screen:    { flex: 1, backgroundColor: colors.bg },
  content:   { padding: 12, gap: 10 },
  push:      { flexGrow: 1 },
  wrap:      { flexWrap: 'wrap' },
  center:    { textAlign: 'center' },
  title:     { color: colors.text, fontSize: 17, fontWeight: font.bold },

  fighter:   { flexDirection: 'row', alignItems: 'center', gap: 10 },
  team:       { flexDirection: 'row', gap: 6 },
  place:      { flex: 1, minWidth: 0, maxWidth: 96 },
  member:     { alignItems: 'center', gap: 2, padding: 4, borderRadius: 8, borderWidth: 1, borderColor: 'transparent', backgroundColor: colors.bg + '80' },
  memberOver: { backgroundColor: colors.surface },
  onField:    { borderColor: colors.accent },
  fainted:    { opacity: 0.35 },
  memberName: { color: colors.text, fontSize: 11, maxWidth: '100%' },
  smallTrack: { alignSelf: 'stretch', height: 4, marginVertical: 1 },

  empty:     { alignItems: 'center', gap: 6, paddingVertical: 48 },
});
