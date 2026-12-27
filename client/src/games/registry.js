import FourInARowBoard from './FourInARowBoard.jsx';
import LudoBoard from './LudoBoard.jsx';
import WordGridBoard from './WordGridBoard.jsx';

export const BOARD_COMPONENTS = {
  'four-in-a-row': FourInARowBoard,
  'ludo': LudoBoard,
  'word-grid': WordGridBoard,
};

export function boardFor(gameId) {
  return BOARD_COMPONENTS[gameId] || null;
}