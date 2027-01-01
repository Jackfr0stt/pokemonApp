import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BAD, bt, GOOD, MoveRow, SpeedLine, TrainerMark, WARN, wash } from '@/components/battle';
import { Markable, MarkedSprite, useMarks, useMyMarks } from '@/components/Markable';
import { Ionicons } from '@expo/vector-icons';
import { getTrainer } from '@/lib/data';
import type { Battler, LiveBattle, MgbaSnapshot } from '@/lib/mgba/decode';
import { getSpeciesTypes } from '@/lib/calc';
import { matchup, type MoveResult } from '@/lib/mgba/matchup';
import { abilitiesUnsure, previewBattle, upcomingFights, type Upcoming } from '@/lib/mgba/nextFight';
import { useLiveGame } from '@/lib/mgba/useLiveBattle';
import { colors, font } from '@/lib/theme';

// The desktop app's battle panel: the fight in the game beside it, kept up to date.
// Between fights it shows the next boss instead.

const typesOf = (b: Battler) => b.mon.types?.length ? b.mon.types : getSpeciesTypes(b.mon.species);
const STAT_NAMES = { atk: 'Atk', def: 'Def', spa: 'SpA', spd: 'SpD', spe: 'Spe' } as const;
const STATUS_NAMES = { brn: 'Burned', par: 'Paralyzed', psn: 'Poisoned', tox: 'Badly poisoned', frz: 'Frostbite', slp: 'Asleep' } as const;

const nameOf = (b: Battler) => b.mon.species;
const percentLeft = (b: Battler) => b.maxHp ? b.hp / b.maxHp * 100 : 0;

// Hardcore Mode's list has every Radical Red trainer, and the names are the same in both
const trainerName = (battle: LiveBattle) =>
  battle.locationId && battle.trainerId ? getTrainer(battle.game, battle.locationId, battle.trainerId, battle.game === 'radical-red' ? 'hardcore' : '')?.name : null;

const shortName = (name: string | null | undefined) => name?.replace(/\s*\(.*$/, '').replace(/\s*\n\s*/g, ' ');

function title(battle: LiveBattle): string {
  if (!battle.number) return battle.theirs.length > 1 ? 'Wild battle' : `Wild ${battle.theirs[0] ? nameOf(battle.theirs[0]) : 'battle'}`;
  return shortName(trainerName(battle)) || 'Trainer battle';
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

/** `header` takes the place of the title. */
function Fight({ battle, header }: { battle: LiveBattle; header?: ReactNode }) {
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
        {header}
        <View style={[bt.row, st.wrap]}>
          {!header && <Text style={[st.title, st.push]} numberOfLines={1}>{title(battle)}</Text>}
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

function FightList({ heading, fights, current, onPick }: { heading: string; fights: Upcoming[]; current: Upcoming; onPick: (key: string) => void }) {
  if (!fights.length) return null;
  return (
    <View style={bt.card}>
      <Text style={bt.heading}>{heading}</Text>
      {fights.map(f => (
        <Pressable
          key={f.key} onPress={() => onPick(f.key)} accessibilityRole="button"
          style={state => [st.choice, (state as { hovered?: boolean }).hovered && st.choiceOver, f === current && st.onField]}
        >
          <Text style={[bt.moveName, bt.grow]} numberOfLines={1}>{fightName(f)}</Text>
          <Text style={[bt.muted, st.choicePlace]} numberOfLines={1}>{f.locationName}</Text>
        </Pressable>
      ))}
    </View>
  );
}

// "If you chose ..." is only how the list tells the rival's teams apart
const fightName = (f: Upcoming) => /^if you chose/i.test(f.trainer.name ?? '') ? 'Rival' : shortName(f.trainer.name) || 'Trainer';

/** Between fights: the next boss against your party, and the others still to beat. */
function NextFight({ save }: { save: MgbaSnapshot }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [listing, setListing] = useState(false);
  const upcoming = useMemo(() => upcomingFights(save), [save]);
  const fights = upcoming?.fights ?? [], next = upcoming?.next ?? 0;
  const found = fights.findIndex(f => f.key === picked), at = found < 0 ? next : found;
  const fight = fights[at] as Upcoming | undefined;
  const battle = useMemo(() => fight && previewBattle(save, fight), [save, fight]);
  if (!fight || !battle) {
    return <Empty title={upcoming ? 'Every boss is beaten' : 'No battle right now'} text={upcoming ? 'There is nobody left on the list.' : 'This panel fills in by itself when a fight starts.'} />;
  }

  const pick = (key: string) => { setPicked(key === fights[next].key ? null : key); setListing(false); };
  const Step = ({ by, icon, label }: { by: number; icon: 'chevron-back' | 'chevron-forward'; label: string }) => {
    const to = fights[at + by] as Upcoming | undefined;
    return (
      <Pressable onPress={() => to && pick(to.key)} disabled={!to} style={[st.button, !to && st.fainted]} accessibilityRole="button" accessibilityLabel={label}>
        <Ionicons name={icon} size={16} color={colors.text} />
      </Pressable>
    );
  };
  const header = (
    <View>
      <View style={bt.row}>
        <Text style={[st.label, bt.grow]}>{at === next ? 'Up next' : fight.skipped ? 'Skipped earlier' : 'Later on'}</Text>
        {at !== next && <Pressable onPress={() => pick(fights[next].key)} style={st.button} accessibilityRole="button"><Text style={st.buttonText}>Back to next</Text></Pressable>}
        <Step by={-1} icon="chevron-back" label="Previous boss" />
        <Step by={1} icon="chevron-forward" label="Following boss" />
        <Pressable onPress={() => setListing(!listing)} style={st.button} accessibilityRole="button" accessibilityLabel="Choose a boss" aria-expanded={listing}>
          <Ionicons name={listing ? 'close' : 'list'} size={16} color={colors.text} />
        </Pressable>
      </View>
      <Text style={st.title} numberOfLines={1}>{fightName(fight)}</Text>
      <Text style={bt.muted} numberOfLines={1}>{fight.locationName}</Text>
      {abilitiesUnsure(save, fight) && <Text style={[bt.muted, { color: WARN }]}>Abilities can differ: the Ability Randomizer is on.</Text>}
    </View>
  );
  if (listing) {
    return (
      <>
        <View style={bt.card}><TrainerMark name={fight.trainer.name} />{header}</View>
        <FightList heading="Coming up" fights={fights.slice(next).filter(f => !f.skipped)} current={fight} onPick={pick} />
        <FightList heading="Skipped earlier" fights={fights.filter(f => f.skipped)} current={fight} onPick={pick} />
      </>
    );
  }
  return <Fight key={fight.key} battle={battle} header={header} />;
}

function Empty({ title: heading, text }: { title: string; text: string }) {
  return (
    <View style={st.empty}>
      <Text style={st.title}>{heading}</Text>
      <Text style={[bt.muted, st.center]}>{text}</Text>
    </View>
  );
}

export default function LiveScreen() {
  const { battle, save } = useLiveGame();
  return (
    <ScrollView style={st.screen} contentContainerStyle={st.content}>
      {battle ? <Fight key={battle.number} battle={battle} /> :
       save ? <NextFight save={save} /> :
       <Empty title="No battle right now" text="Load your save to see the next boss." />}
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

  label:       { color: colors.accent, fontSize: 12, fontWeight: font.bold },
  button:      { height: 28, minWidth: 28, paddingHorizontal: 6, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
  buttonText:  { color: colors.text, fontSize: 12 },
  choice:      { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 32, paddingHorizontal: 8, borderRadius: 8, borderWidth: 1, borderColor: 'transparent' },
  choiceOver:  { backgroundColor: colors.surface },
  choicePlace: { maxWidth: '45%' },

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
