import type { GameId } from './GameContext';

/** Where a game's own data is stored. Radical Red keeps the names from when both games shared them. */
export const gameKey = (key: string, game: GameId) => game === 'radical-red' ? key : `${key}:${game}`;
