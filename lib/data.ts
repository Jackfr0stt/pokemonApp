import type { GameId } from './GameContext';

// Bundled JSON — imported at build time so the app is fully offline
import rrRaw from './data/radical-red.json';
import eiRaw from './data/emerald-imperium.json';
import hardcoreRaw from './data/rr-hardcore.json';

export interface StatBlock {
  hp?: number; atk?: number; def?: number;
  spa?: number; spd?: number; spe?: number;
}

export interface Pokemon {
  species:    string;
  level:      number | string;
  nature:     string | null;
  ability:    string | null;
  item:       string | null;
  moves:      string[];
  stats:      StatBlock;
  ivs:        StatBlock;
  evs:        StatBlock;
  speedStat:  number | null;
  types?:     string[];   // only where the name alone gives the wrong ones
}

export interface TrainerPartner {
  name:       string | null;
  pokepaste?: string | null;
  team:       Pokemon[];
}

export interface Trainer {
  id:         string;
  name:       string | null;
  tmReward?:  string | null;
  pokepaste?: string | null;
  team:       Pokemon[];
  partner?:   TrainerPartner;
}

export interface Location {
  id:       string;
  name:     string;
  trainers: Trainer[];
}

export interface TM {
  id:       string;
  code:     string;
  move:     string | null;
  type:     string | null;
  location: string | null;
}

export interface LevelCap {
  trigger: string;
  level:   number;
}

export interface Code {
  code:        string;
  description: string;
}

export interface GameData {
  game:       string;
  locations:  Location[];
  tms:        TM[];
  tutors?:    { move: string; location: string | null }[];
  megaStones?: { stone: string; location: string | null }[];
  levelCaps:  LevelCap[];
  codes:      Code[];
}

const DATA: Record<GameId, GameData> = {
  'radical-red':      rrRaw as GameData,
  'emerald-imperium': eiRaw as GameData,
};

// Radical Red's Hardcore Mode: the same trainers, most of them with another team
const HARDCORE_TEAMS = hardcoreRaw as unknown as Record<string, Pokemon[] | undefined>;
let hardcoreLocations: Location[] | undefined;

function getHardcoreLocations(): Location[] {
  return hardcoreLocations ??= DATA['radical-red'].locations.map(loc => ({
    ...loc,
    trainers: loc.trainers.map(t => {
      const team = HARDCORE_TEAMS[`${loc.id}/${t.id}`];
      // The Poképaste and the partner's team are the ones from Normal Mode
      return team ? { ...t, team, pokepaste: null, partner: undefined } : t;
    }),
  }));
}

export function getGameData(game: GameId): GameData {
  return DATA[game];
}

export function getLocations(game: GameId, hardcore: boolean): Location[] {
  return hardcore && game === 'radical-red' ? getHardcoreLocations() : DATA[game].locations;
}

export function getTrainer(game: GameId, locationId: string, trainerId: string, hardcore = false): Trainer | undefined {
  const loc = getLocations(game, hardcore).find(l => l.id === locationId);
  return loc?.trainers.find(t => t.id === trainerId);
}
