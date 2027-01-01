import type { GameId } from './GameContext';
import type { GameMode } from './gameMode';

// Bundled JSON — imported at build time so the app is fully offline
import rrRaw from './data/radical-red.json';
import eiRaw from './data/emerald-imperium.json';
import hardcoreRaw from './data/rr-hardcore.json';
import hardcoreOnlyRaw from './data/rr-hardcore-only.json';
import eiTrainers from './data/ei-trainers.json';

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
// and some that are ordinary trainers in Normal Mode, each with its place in the list
const HARDCORE_ONLY = hardcoreOnlyRaw as unknown as { loc: string; locName?: string; next?: string; before?: string; trainer: Trainer }[];
let hardcoreLocations: Location[] | undefined;

function getHardcoreLocations(): Location[] {
  if (hardcoreLocations) return hardcoreLocations;
  const locations = DATA['radical-red'].locations.map(loc => ({
    ...loc,
    trainers: loc.trainers.map(t => {
      const team = HARDCORE_TEAMS[`${loc.id}/${t.id}`];
      // The Poképaste and the partner's team are the ones from Normal Mode
      return team ? { ...t, team, pokepaste: null, partner: undefined } : t;
    }),
  }));
  const placeOf = (list: { id: string }[], id?: string) => {
    const at = list.findIndex(x => x.id === id);
    return at < 0 ? list.length : at;
  };
  for (const { loc, locName, next, before, trainer } of HARDCORE_ONLY) {
    let location = locations.find(l => l.id === loc);
    if (!location) {
      location = { id: loc, name: locName ?? loc, trainers: [] };
      locations.splice(placeOf(locations, next), 0, location);
    }
    location.trainers.splice(placeOf(location.trainers, before), 0, trainer);
  }
  return hardcoreLocations = locations;
}

export function getGameData(game: GameId): GameData {
  return DATA[game];
}

// Emerald Imperium's modes keep the teams and change their levels or EVs
const BOSSES = new Set((Object.values(eiTrainers) as [string, string, number?][]).filter(t => t[2] !== undefined).map(t => `${t[0]}/${t[2]}`));
const imperiumLocations = new Map<GameMode, Location[]>();

/** Easy Mode takes 2 levels off, also from "Highest Lv -1". */
export function easyLevel(level: Pokemon['level']): Pokemon['level'] {
  if (typeof level === 'number') return Math.max(1, level - 2);
  return level.replace(/^(Highest\s+Lv)(?:\s+-(\d+))?/i, (_, name, below) => `${name} -${Number(below ?? 0) + 2}`);
}

function getImperiumLocations(mode: GameMode): Location[] {
  const made = imperiumLocations.get(mode);
  if (made) return made;
  const easy = mode.startsWith('easy'), noEvs = mode.endsWith('no-evs');
  const locations = DATA['emerald-imperium'].locations.map(loc => ({
    ...loc,
    trainers: loc.trainers.map((t, at) => {
      const boss = easy && BOSSES.has(`${loc.id}/${at}`);
      if (!boss && !noEvs) return t;
      return {
        ...t, pokepaste: null,   // the team as it is in Normal Mode, like the speeds
        team: t.team.map(m => ({
          ...m, speedStat: null,
          ...(boss ? { level: easyLevel(m.level) } : {}),
          ...(noEvs ? { evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 } } : {}),
        })),
      };
    }),
  }));
  imperiumLocations.set(mode, locations);
  return locations;
}

export function getLocations(game: GameId, mode: GameMode): Location[] {
  if (!mode) return DATA[game].locations;
  return game === 'radical-red' ? getHardcoreLocations() : getImperiumLocations(mode);
}

export function getTrainer(game: GameId, locationId: string, trainerId: string, mode: GameMode = ''): Trainer | undefined {
  const loc = getLocations(game, mode).find(l => l.id === locationId);
  return loc?.trainers.find(t => t.id === trainerId);
}
