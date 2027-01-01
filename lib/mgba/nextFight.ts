import rrTrainers from '../data/rr-trainers.json';
import eiTrainers from '../data/ei-trainers.json';
import { getComputedStats, getMonInGame, getSpeciesTypes } from '../calc';
import { resolveLevel, trainerMonToCalcMon } from '../calc/trainerMon';
import { trainerWeather } from '../calc/trainerWeather';
import { getLocations, type Pokemon, type Trainer } from '../data';
import type { GameId } from '../GameContext';
import type { BoxMon } from '../myBox';
import { toBytes } from './bytes';
import { abilitiesRandomized, decodeParty, modeOf, type Battler, type LiveBattle, type MgbaSnapshot } from './decode';
import { levelCapOf } from './levelCap';

// Which boss or mini-boss comes next, from the trainers the save has beaten.

/** The flag of a beaten trainer is this plus the trainer's number, in both games. */
const BEATEN = 0x500;

// Radical Red's fights in story order, by trainer number: the order of the game's
// Hardcore table (0x0912c9b4), with the few trainers it leaves out put where they
// stand. Of those in brackets only one is fought.
const RR_ORDER: (number | number[])[] = [
  [329, 330, 331], 44, 104, 4, 21, 45, 414, 117, 170, 46, [332, 333, 334], 110, 123, 92, 122, 144, 356, [47, 8], 415, 355,
  146, 126, 134, 50, 49, 423, 416, 154, 155, 474, 163, 171, 402, 417, 52, 357, 366, 367, 348, 448, 369, 370, 371,
  199, 250, 249, 201, 202, 251, 285, 477, 233, 206, 309, 308, 307, 300, 467, 466, 268, 301, 195, 302,
  [432, 433, 434], 53, 349, 317, 420, 25, 56, 48, 51, 18, 16, 17, 15, 57, 292, 418, [58, 59, 60], 65,
  61, 335, 219, 454, 455, [62, 63, 64], 179, 215, 180, 419, 70, 72, 67, 68, 69, 20, 19, 66, 74, [435, 436, 437], 26,
  406, 396, 404, 403, 394, 393, 485, [77, 78], [80, 81], [83, 84], [86, 87], [438, 439, 440],
];
// Emerald Imperium's list is in story order already. These pairs are one trainer
// with two teams, and the Hot House can be fought again and again.
const EI_EITHER = [[852, 23], [261, 586], [262, 587], [263, 588]];
const EI_REPEATED = 'hot-house-rewards-upto-7-badge';

const GYM_LEADERS: Record<GameId, number[]> = {
  'radical-red':      [414, 415, 416, 417, 418, 419, 420, 74],
  'emerald-imperium': [265, 266, 267, 268, 269, 270, 568, 272],
};

// Bugsy's team and Gardenia's depend on whether the third badge was won
const AFTER_BADGE: Record<GameId, { badge: number; before: number; after: number }> = {
  'radical-red':      { badge: 0x822, before: 47, after: 8 },
  'emerald-imperium': { badge: 0x869, before: 852, after: 23 },
};

// The starter as each game stores it
const STARTERS: Record<GameId, string[]> = {
  'radical-red':      ['grass', 'water', 'fire'],
  'emerald-imperium': ['grass', 'fire', 'water'],
};
const starterIn = (name: string) => {
  const [, chosen] = name.toLowerCase().match(/you chose (?:an? )?(\w+)/) ?? [];
  return chosen && ({ bulbasaur: 'grass', squirtle: 'water', charmander: 'fire' }[chosen] ?? chosen);
};

interface Fight { numbers: number[]; locationId: string; trainerId: string }
/** One fight of the story; with several entries only one of them is fought. */
type Step = Fight[];

const TRAINERS = {
  'radical-red': rrTrainers, 'emerald-imperium': eiTrainers,
} as unknown as Record<GameId, Record<string, [location: string, trainer: string]>>;

function makeSteps(game: GameId): Step[] {
  const fights = new Map<string, Fight>();   // some fights have several numbers
  for (const [number, [locationId, trainerId]] of Object.entries(TRAINERS[game])) {
    const key = `${locationId}/${trainerId}`, fight = fights.get(key);
    if (fight) fight.numbers.push(Number(number));
    else fights.set(key, { numbers: [Number(number)], locationId, trainerId });
  }
  const unique = (list: (Fight | undefined)[]) => [...new Set(list.filter((f): f is Fight => !!f))];
  const byNumber = (n: number) => [...fights.values()].find(f => f.numbers.includes(n));
  if (game === 'radical-red') return RR_ORDER.map(entry => unique([entry].flat().map(byNumber)));

  const steps: Step[] = [], placed = new Set<Fight>();
  let rivals: { place: string; step: Step } | undefined;
  for (const location of getLocations(game, '')) {
    if (location.id === EI_REPEATED) continue;
    for (const trainer of location.trainers) {
      const fight = fights.get(`${location.id}/${trainer.id}`);
      if (!fight || placed.has(fight)) continue;
      const name = trainer.name ?? '';
      // The same rival fight is listed once for each starter
      const place = starterIn(name) ? name.replace(/\(if you chose.*$/i, '') : '';
      if (place && rivals?.place === place) { rivals.step.push(fight); placed.add(fight); continue; }
      const step = unique([fight, ...(EI_EITHER.find(pair => pair.some(n => fight.numbers.includes(n))) ?? []).map(byNumber)]);
      step.forEach(f => placed.add(f));
      steps.push(step);
      if (place) rivals = { place, step };
    }
  }
  return steps;
}
const made: Partial<Record<GameId, Step[]>> = {};
export const storySteps = (game: GameId) => made[game] ??= makeSteps(game);

export interface Upcoming {
  key:          string;
  number:       number;
  trainer:      Trainer;
  locationId:   string;
  locationName: string;
  skipped:      boolean;   // passed by: something later is beaten already
}

/**
 * The fights not won yet, in story order, and which of them is next: the first
 * one after everything beaten so far, as many on the way are optional. A gym
 * leader cannot be passed by. Undefined when the snapshot does not tell.
 */
export function upcomingFights(snap: MgbaSnapshot): { fights: Upcoming[]; next: number } | undefined {
  if (!snap.progress) return undefined;
  const game = snap.game ?? 'radical-red', progress = toBytes(snap.progress);
  const isSet = (flag: number) => ((progress[flag >> 3] >> (flag & 7)) & 1) !== 0;
  const steps = storySteps(game), locations = getLocations(game, modeOf(snap) ?? '');
  const won = steps.map(step => step.some(f => f.numbers.some(n => isSet(BEATEN + n))));
  const last = won.lastIndexOf(true);

  const starter = snap.starter === undefined ? undefined : STARTERS[game][snap.starter];
  const { badge, before, after } = AFTER_BADGE[game], unused = isSet(badge) ? before : after;
  const fights: Upcoming[] = [];
  let next = -1;
  steps.forEach((step, i) => {
    if (won[i]) return;
    const first = fights.length;
    for (const { numbers, locationId, trainerId } of step) {
      const location = locations.find(l => l.id === locationId);
      const trainer  = location?.trainers.find(t => t.id === trainerId);   // some are only in Hardcore Mode's list
      if (!location || !trainer) continue;
      const needs = starterIn(trainer.name ?? '');
      if ((needs && starter && needs !== starter) || (step.length > 1 && numbers.includes(unused))) continue;
      fights.push({ key: `${locationId}/${trainerId}`, number: numbers[0], trainer, locationId, locationName: location.name, skipped: i < last });
    }
    const required = step.some(f => f.numbers.some(n => GYM_LEADERS[game].includes(n)));
    if (next < 0 && fights.length > first && (i > last || required)) next = first;
  });
  return { fights, next: next < 0 ? 0 : next };
}

function toBattler(game: GameId, mon: Pokemon, slot: number, cap: number): Battler {
  const level = resolveLevel(mon.level, cap), calc = trainerMonToCalcMon(game, mon, level);
  const real = getMonInGame(game, calc), hp = getComputedStats(real)?.hp ?? 0;
  const moves = [0, 1, 2, 3].map(i => mon.moves[i] ?? '') as BoxMon['moves'];
  return {
    slot, hp, maxHp: hp, status: '', boosts: {}, calc,
    mon: {
      id: `next-${slot}`, species: mon.species, level, nature: calc.nature ?? 'Hardy', ability: mon.ability ?? undefined,
      item: /^no item$/i.test(mon.item ?? '') ? '' : mon.item ?? '', moves, evs: calc.evs ?? {}, ivs: calc.ivs, types: real.types ?? getSpeciesTypes(calc.species),
    },
  };
}

const NO_EFFECTS = { reflect: false, lightScreen: false, tailwind: false };

/** An upcoming fight as if it started now, with your party healed. */
export function previewBattle(snap: MgbaSnapshot, { trainer, number, locationId }: Upcoming): LiveBattle {
  const game = snap.game ?? 'radical-red', cap = levelCapOf(snap) ?? 100;
  const team = [...trainer.team, ...(trainer.partner?.team ?? [])].filter(m => m.species);
  return {
    game, number, locationId, trainerId: trainer.id,
    double: /double|tag team|&/i.test(trainer.name ?? ''),
    team: [], active: 0, oursOut: [], theirsOut: [],
    ours: decodeParty(snap).map(b => ({ ...b, hp: b.maxHp, status: '' as const })),
    theirs: team.map((mon, slot) => toBattler(game, mon, slot, cap)),
    ...trainerWeather(trainer, locationId),
    trickRoom: false, ourSide: NO_EFFECTS, theirSide: NO_EFFECTS,
  };
}

/** The Ability Randomizer changes this trainer's abilities, so the listed ones may be wrong. */
export const abilitiesUnsure = (snap: MgbaSnapshot, fight: Upcoming) => abilitiesRandomized(snap, fight.number);
