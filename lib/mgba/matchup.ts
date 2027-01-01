import {
  getBattleSpeed, getMegaForm, getMoveDetails, getSpeciesAbility, isMegaStone, runCalc,
  type CalcField, type CalcMon, type CalcResult,
} from '../calc';
import type { GameId } from '../GameContext';
import type { Battler, LiveBattle } from './decode';

/** A battler as the calculator needs it, with its current HP, status and boosts. */
export function battlerToCalcMon(game: GameId, b: Battler, opponent: boolean): CalcMon {
  if (b.calc) return b.calc;
  const { mon } = b;
  // Trainers Mega Evolve on their first turn, before anyone attacks
  const mega = opponent && mon.item && isMegaStone(mon.item) && !mon.species.includes('-Mega') ? getMegaForm(game, mon.species, mon.item) : mon.species;
  const evolves = mega !== mon.species;
  return {
    species: mega, level: mon.level, nature: mon.nature, evs: mon.evs, ivs: mon.ivs,
    ability: evolves ? getSpeciesAbility(game, mega) ?? undefined : mon.ability,
    item: mon.item || undefined,
    boosts: b.boosts, status: b.status || undefined,
    curHP: b.maxHp ? Math.max(1, b.hp / b.maxHp * 100) : 100,
    ...(evolves ? {} : { baseStats: mon.baseStats, types: mon.types }),
  };
}

export interface MoveResult {
  name:     string;
  type:     string | null;
  isStatus: boolean;
  varies:   boolean;  // the calculator cannot work this one out
  min:      number;   // percent of full HP
  max:      number;
  koChance: number;   // 0 to 1, from the target's current HP
  hits:     number | null;   // attacks needed on average, null when it does nothing
}

/** A calculation in the terms the panels show. `defenderHp` is what the target has left. */
export function toMoveResult(game: GameId, name: string, result: CalcResult | null, defenderHp: number): MoveResult {
  const { type, category, power } = getMoveDetails(game, name);
  const isStatus = category === 'Status';
  if (isStatus || !result || !(result.percentMax > 0)) return { name, type, isStatus, varies: !isStatus && !power, min: 0, max: 0, koChance: 0, hits: null };
  const rolls = result.damage;
  const average = rolls.reduce((sum, d) => sum + d, 0) / rolls.length;
  return {
    name, type, isStatus: false, varies: false, min: result.percentMin, max: result.percentMax,
    koChance: rolls.filter(d => d >= defenderHp).length / rolls.length,
    hits: Math.ceil(defenderHp / average),
  };
}

function moveResults(game: GameId, attacker: CalcMon, defender: CalcMon, moves: string[], defenderHp: number, field: CalcField): MoveResult[] {
  return moves.filter(Boolean).map(name => toMoveResult(game, name, runCalc(game, attacker, defender, name, field), defenderHp));
}

/** Who moves first, moves of equal priority assumed. */
export function firstToMove(mine: number, theirs: number, trickRoom: boolean): 'me' | 'them' | 'tie' {
  return mine === theirs ? 'tie' : (mine > theirs) !== trickRoom ? 'me' : 'them';
}

export interface Matchup {
  mine: MoveResult[];
  theirs: MoveResult[];
  mySpeed: number;
  theirSpeed: number;
  first: ReturnType<typeof firstToMove>;
}

export function matchup(battle: LiveBattle, mine: Battler, theirs: Battler): Matchup {
  const { game } = battle;
  const me = battlerToCalcMon(game, mine, false), them = battlerToCalcMon(game, theirs, true);
  const shared: CalcField = { format: battle.double ? 'Doubles' : 'Singles', weather: battle.weather, terrain: battle.terrain };
  const mySpeed = getBattleSpeed(game, me, shared, battle.ourSide.tailwind), theirSpeed = getBattleSpeed(game, them, shared, battle.theirSide.tailwind);
  return {
    mine:   moveResults(game, me, them, mine.mon.moves, theirs.hp, { ...shared, defReflect: battle.theirSide.reflect, defLightScreen: battle.theirSide.lightScreen }),
    theirs: moveResults(game, them, me, theirs.mon.moves, mine.hp, { ...shared, defReflect: battle.ourSide.reflect, defLightScreen: battle.ourSide.lightScreen }),
    mySpeed, theirSpeed, first: firstToMove(mySpeed, theirSpeed, battle.trickRoom),
  };
}
