export const GAME_ID = 'four-in-a-row';
export const DISPLAY_NAME = 'Four in a Row';
export const DESCRIPTION = 'Drop chips, connect four. Fast and simple.';
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 2;
export const TAGS = ['2-Player', 'Quick Play'];
export const ESTIMATED_MINUTES = 3;
export const ACCENT = '#5b8cff';

const COLS = 7;
const ROWS = 6;

export function createGame(players) {
  return {
    game: GAME_ID,
    players,
    board: Array(ROWS * COLS).fill(null),
    turnIndex: 0,
    status: 'playing',
    winnerId: null,
    winLine: null,
    draw: false,
    lastMove: null,
    startedAt: Date.now(),
  };
}

function lowestEmptyRow(board, column) {
  for (let row = ROWS - 1; row >= 0; row--) {
    if (!board[row * COLS + column]) return row;
  }
  return -1;
}

function winningLine(board, row, col) {
  const player = board[row * COLS + col];
  if (!player) return null;
  const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
  for (const [dr, dc] of dirs) {
    const cells = [];
    for (let k = -3; k <= 3; k++) {
      const r = row + dr * k;
      const c = col + dc * k;
      if (r < 0 || r >= ROWS || c < 0 || c >= COLS) continue;
      const idx = r * COLS + c;
      if (board[idx] === player) cells.push(idx);
      else cells.length = 0;
      if (cells.length === 4) return cells.slice();
    }
  }
  return null;
}

export function applyMove(state, userId, action) {
  if (state.status !== 'playing') return { ok: false, error: 'Game is not active.' };
  if (state.players[state.turnIndex] !== userId) return { ok: false, error: 'Not your turn.' };
  const column = action?.column;
  if (!Number.isInteger(column) || column < 0 || column >= COLS) {
    return { ok: false, error: 'Invalid column.' };
  }
  const row = lowestEmptyRow(state.board, column);
  if (row === -1) return { ok: false, error: 'That column is full.' };

  const board = state.board.slice();
  board[row * COLS + column] = userId;
  const next = { ...state, board, lastMove: { row, column, userId } };

  const line = winningLine(board, row, column);
  if (line) {
    next.status = 'over';
    next.winnerId = userId;
    next.winLine = line;
  } else if (board.every(Boolean)) {
    next.status = 'over';
    next.draw = true;
  } else {
    next.turnIndex = 1 - state.turnIndex;
  }

  return { ok: true, state: next };
}

export function getValidMoves(state, userId) {
  if (state.status !== 'playing') return [];
  if (state.players[state.turnIndex] !== userId) return [];
  const moves = [];
  for (let c = 0; c < COLS; c++) {
    if (lowestEmptyRow(state.board, c) !== -1) moves.push({ column: c });
  }
  return moves;
}

export function getGameState(state) {
  return state;
}

export function isOver(state) {
  return state.status === 'over';
}

export function getResult(state) {
  return {
    winnerId: state.winnerId ?? null,
    draw: !!state.draw,
    players: state.players,
  };
}