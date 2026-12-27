import * as fourInARow from './fourInARow.js';
import * as ludo from './ludo.js';
import * as wordGrid from './wordGrid.js';

export const GAMES = {
  [fourInARow.GAME_ID]: fourInARow,
  [ludo.GAME_ID]: ludo,
  [wordGrid.GAME_ID]: wordGrid,
};

export function getGame(id) {
  return GAMES[id] || null;
}

export function listGames() {
  return Object.values(GAMES).map((g) => ({
    id: g.GAME_ID,
    name: g.DISPLAY_NAME,
    description: g.DESCRIPTION,
    minPlayers: g.MIN_PLAYERS,
    maxPlayers: g.MAX_PLAYERS,
    tags: g.TAGS,
    estimatedMinutes: g.ESTIMATED_MINUTES,
    accent: g.ACCENT,
  }));
}