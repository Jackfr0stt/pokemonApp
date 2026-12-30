import { unmark } from '@/components/Markable';
import { loadMaxLevel, saveMaxLevel } from './calc/trainerMon';
import type { GameId } from './GameContext';
import { saveHardcore } from './hardcore';
import { loadBox, saveBox } from './myBox';

/** Empties one game's box, with its marks and highest level, for a new run. */
export async function clearGameData(game: GameId): Promise<void> {
  // Until it has been opened once, Emerald Imperium still leans on what the two games shared
  const other: GameId = game === 'radical-red' ? 'emerald-imperium' : 'radical-red';
  await loadBox(other);
  await saveMaxLevel(other, await loadMaxLevel(other));

  unmark((await loadBox(game)).map(mon => mon.id));
  await saveBox(game, []);
  await saveMaxLevel(game, 100);
  if (game === 'radical-red') saveHardcore(false);   // until the new save says otherwise
}
