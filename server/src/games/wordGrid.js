import crypto from 'node:crypto';
import { WORDS, TILE_DISTRIBUTION, LETTER_VALUES } from './wordList.js';

export const GAME_ID = 'word-grid';
export const DISPLAY_NAME = 'Word Grid';
export const DESCRIPTION = 'Build words on a 15×15 board. Triple word scores and bingos included.';
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const TAGS = ['2-4 Players', 'Word', 'Strategy'];
export const ESTIMATED_MINUTES = 20;
export const ACCENT = '#6ee7b7';

const SIZE = 15;
const CENTER = 7;
const RACK_SIZE = 7;

// Standard multiplier layout (null = normal, DLS/TLS/DWS/TWS = multiplier)
const MULT = (() => {
  const m = Array(SIZE * SIZE).fill(null);
  const DLS = 'DLS', TLS = 'TLS', DWS = 'DWS', TWS = 'TWS';
  const sets = {
    [TWS]: [[0,0],[0,7],[0,14],[7,0],[7,14],[14,0],[14,7],[14,14]],
    [DWS]: [[1,1],[2,2],[3,3],[4,4],[10,10],[11,11],[12,12],[13,13],
            [1,13],[2,12],[3,11],[4,10],[10,4],[11,3],[12,2],[13,1]],
    [TLS]: [[1,5],[1,9],[5,1],[5,5],[5,9],[5,13],[9,1],[9,5],[9,9],[9,13],[13,5],[13,9]],
    [DLS]: [[0,3],[0,11],[2,6],[2,8],[3,0],[3,7],[3,14],[6,2],[6,6],[6,8],[6,12],
            [7,3],[7,11],[8,2],[8,6],[8,8],[8,12],[11,0],[11,7],[11,14],[12,6],[12,8],[14,3],[14,11]],
  };
  for (const [kind, coords] of Object.entries(sets)) {
    for (const [r, c] of coords) m[r * SIZE + c] = kind;
  }
  return m;
})();

export const BOARD_MULTIPLIERS = MULT;

function buildBag() {
  const bag = [];
  let i = 0;
  for (const [letter, count, value] of TILE_DISTRIBUTION) {
    for (let k = 0; k < count; k++) {
      bag.push({ id: `t${i++}`, letter, value, isBlank: letter === '' });
    }
  }
  return bag;
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function draw(bag, count) {
  return { drawn: bag.slice(0, count), rest: bag.slice(count) };
}

export function createGame(players) {
  let bag = shuffle(buildBag());
  const racks = {};
  for (const p of players) {
    const { drawn, rest } = draw(bag, RACK_SIZE);
    racks[p] = drawn;
    bag = rest;
  }
  return {
    game: GAME_ID,
    players,
    board: Array(SIZE * SIZE).fill(null),
    racks,
    bag,
    scores: Object.fromEntries(players.map((p) => [p, 0])),
    turnIndex: 0,
    status: 'playing',
    winnerIds: [],
    passCount: 0,
    lastMove: null,
    startedAt: Date.now(),
  };
}

function inBounds(r, c) { return r >= 0 && r < SIZE && c >= 0 && c < SIZE; }
function idx(r, c) { return r * SIZE + c; }

function letterAt(board, r, c) {
  const cell = board[idx(r, c)];
  return cell ? cell.letter : null;
}

function wordAt(board, r, c, dr, dc) {
  let sr = r, sc = c;
  while (inBounds(sr - dr, sc - dc) && letterAt(board, sr - dr, sc - dc)) {
    sr -= dr; sc -= dc;
  }
  const cells = [];
  let rr = sr, cc = sc;
  while (inBounds(rr, cc) && letterAt(board, rr, cc)) {
    cells.push([rr, cc]);
    rr += dr; cc += dc;
  }
  const word = cells.map(([a, b]) => letterAt(board, a, b)).join('');
  return { word, cells };
}

function validateAndScore(state, userId, placements) {
  const rack = state.racks[userId] || [];
  const board = state.board.slice();

  // All placements must be on empty cells, unique, in one line.
  const seen = new Set();
  const byTile = new Map(rack.map((t) => [t.id, t]));

  for (const p of placements) {
    if (!inBounds(p.row, p.col)) return { ok: false, error: 'Placement out of bounds.' };
    const key = `${p.row},${p.col}`;
    if (seen.has(key)) return { ok: false, error: 'Two tiles on the same cell.' };
    seen.add(key);
    if (board[idx(p.row, p.col)]) return { ok: false, error: 'That cell is already occupied.' };
    if (!byTile.has(p.tileId)) return { ok: false, error: 'You do not have that tile.' };
  }

  if (placements.length === 0) return { ok: false, error: 'Place at least one tile.' };

  const rows = new Set(placements.map((p) => p.row));
  const cols = new Set(placements.map((p) => p.col));
  const horizontal = rows.size === 1;
  const vertical = cols.size === 1;
  if (!horizontal && !vertical) return { ok: false, error: 'Place tiles in a single row or column.' };

  // Place tiles (with blank handling)
  const placedCells = [];
  for (const p of placements) {
    const tile = byTile.get(p.tileId);
    const letter = (tile.isBlank ? p.letter || '' : tile.letter).toUpperCase();
    if (!letter) return { ok: false, error: 'Blank tile needs a letter.' };
    board[idx(p.row, p.col)] = { letter, value: tile.value, playerId: userId, isNew: true, tileId: tile.id };
    placedCells.push([p.row, p.col]);
  }

  // Connectivity check
  const isFirstMove = state.board.every((c) => !c);
  if (isFirstMove) {
    const coversCenter = placedCells.some(([r, c]) => r === CENTER && c === CENTER);
    if (!coversCenter) return { ok: false, error: 'First move must cover the center square.' };
  } else {
    let connected = false;
    for (const [r, c] of placedCells) {
      for (const [dr, dc] of [[1,0],[-1,0],[0,1],[0,-1]]) {
        const nr = r + dr, nc = c + dc;
        if (inBounds(nr, nc) && state.board[idx(nr, nc)]) connected = true;
      }
    }
    if (!connected) return { ok: false, error: 'New tiles must connect to existing tiles.' };
  }

    // Contiguity check along the chosen axis.
  // Walk from min to max coordinate of the newly placed tiles.
  // A cell counts as filled if it has a newly placed tile OR an existing
  // tile already on the board — only an empty cell in between rejects.
  if (horizontal) {
    const row = placements[0].row;
    const colsSorted = placements.map((p) => p.col).sort((a, b) => a - b);
    const minCol = colsSorted[0];
    const maxCol = colsSorted[colsSorted.length - 1];

    for (let c = minCol; c <= maxCol; c++) {
      if (!letterAt(board, row, c)) {
        return { ok: false, error: 'Tiles must be placed contiguously.' };
      }
    }
  } else {
    const col = placements[0].col;
    const rowsSorted = placements.map((p) => p.row).sort((a, b) => a - b);
    const minRow = rowsSorted[0];
    const maxRow = rowsSorted[rowsSorted.length - 1];

    for (let r = minRow; r <= maxRow; r++) {
      if (!letterAt(board, r, col)) {
        return { ok: false, error: 'Tiles must be placed contiguously.' };
      }
    }
  }

  // Find all formed words
  const found = new Map(); // key -> { word, cells }
  const seenKeys = new Set();
  const addWord = (cells) => {
    const key = cells.map(([r, c]) => `${r},${c}`).sort().join('|');
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    const word = cells.map(([r, c]) => letterAt(board, r, c)).join('');
    found.set(key, { word, cells });
  };

  for (const [r, c] of placedCells) {
    const h = wordAt(board, r, c, 0, 1);
    if (h.cells.length >= 2) addWord(h.cells);
    const v = wordAt(board, r, c, 1, 0);
    if (v.cells.length >= 2) addWord(v.cells);
  }

  if (found.size === 0) return { ok: false, error: 'Place tiles to form a word.' };

  // Validate all words
  for (const { word } of found.values()) {
    if (!WORDS.has(word.toLowerCase())) {
      return { ok: false, error: `"${word}" is not in the dictionary.` };
    }
  }

  // Score
  let totalScore = 0;
  const newCellSet = new Set(placedCells.map(([r, c]) => `${r},${c}`));
  for (const { cells } of found.values()) {
    let wordScore = 0;
    let wordMult = 1;
    for (const [r, c] of cells) {
      const cell = board[idx(r, c)];
      const letterScore = cell.value || LETTER_VALUES[cell.letter] || 0;
      let cellScore = letterScore;
      if (newCellSet.has(`${r},${c}`)) {
        const mult = MULT[idx(r, c)];
        if (mult === 'DLS') cellScore *= 2;
        else if (mult === 'TLS') cellScore *= 3;
        else if (mult === 'DWS') wordMult *= 2;
        else if (mult === 'TWS') wordMult *= 3;
      }
      wordScore += cellScore;
    }
    totalScore += wordScore * wordMult;
  }
  if (placedCells.length === RACK_SIZE) totalScore += 50;

  // Remove placed tiles from rack and draw new
  const usedIds = new Set(placements.map((p) => p.tileId));
  let newRack = rack.filter((t) => !usedIds.has(t.id));
  let bag = state.bag.slice();
  const refill = RACK_SIZE - newRack.length;
  const { drawn, rest } = draw(bag, refill);
  newRack = [...newRack, ...drawn];
  bag = rest;

  const finalBoard = board.map((c) => (c && c.isNew ? { ...c, isNew: false } : c));

  const newState = {
    ...state,
    board: finalBoard,
    racks: { ...state.racks, [userId]: newRack },
    bag,
    scores: { ...state.scores, [userId]: state.scores[userId] + totalScore },
    passCount: 0,
    lastMove: {
      playerId: userId,
      words: [...found.values()].map((f) => f.word),
      score: totalScore,
      placements,
      at: Date.now(),
    },
  };

  // End: bag empty and a player can't play? Simplify: end when bag empty and a player has 0 tiles.
  if (bag.length === 0 && newRack.length === 0) {
    newState.status = 'over';
    // Highest score wins; tie -> draw
    const sorted = [...Object.entries(newState.scores)].sort((a, b) => b[1] - a[1]);
    const top = sorted[0][1];
    newState.winnerIds = sorted.filter(([, s]) => s === top).map(([id]) => id);
  } else {
    newState.turnIndex = (state.turnIndex + 1) % state.players.length;
  }

  return { ok: true, state: newState };
}

export function applyMove(state, userId, action) {
  if (state.status !== 'playing') return { ok: false, error: 'Game is over.' };
  const turnIdx = state.players.indexOf(userId);
  if (turnIdx === -1) return { ok: false, error: 'Not a player in this game.' };
  if (state.turnIndex !== turnIdx) return { ok: false, error: 'Not your turn.' };

  if (action?.type === 'submit') {
    return validateAndScore(state, userId, action.placements || []);
  }

  if (action?.type === 'pass') {
    const passCount = state.passCount + 1;
    if (passCount >= state.players.length * 2) {
      const sorted = [...Object.entries(state.scores)].sort((a, b) => b[1] - a[1]);
      const top = sorted[0][1];
      return {
        ok: true,
        state: {
          ...state,
          status: 'over',
          winnerIds: sorted.filter(([, s]) => s === top).map(([id]) => id),
          passCount,
        },
      };
    }
    return {
      ok: true,
      state: { ...state, passCount, turnIndex: (state.turnIndex + 1) % state.players.length },
    };
  }

  if (action?.type === 'exchange') {
    const ids = new Set(action.tileIds || []);
    if (ids.size === 0) return { ok: false, error: 'Select tiles to exchange.' };
    if (state.bag.length < ids.size) return { ok: false, error: 'Not enough tiles in the bag.' };
    const rack = state.racks[userId] || [];
    const toSwap = rack.filter((t) => ids.has(t.id));
    if (toSwap.length !== ids.size) return { ok: false, error: 'Invalid tile selection.' };
    const kept = rack.filter((t) => !ids.has(t.id));
    const bagWithSwapped = shuffle([...state.bag, ...toSwap]);
    const { drawn, rest } = draw(bagWithSwapped, RACK_SIZE - kept.length);
    return {
      ok: true,
      state: {
        ...state,
        racks: { ...state.racks, [userId]: [...kept, ...drawn] },
        bag: rest,
        passCount: 0,
        turnIndex: (state.turnIndex + 1) % state.players.length,
      },
    };
  }

  return { ok: false, error: 'Unknown action.' };
}

export function getValidMoves(state, userId) {
  if (state.status !== 'playing') return [];
  const idx2 = state.players.indexOf(userId);
  if (idx2 !== state.turnIndex) return [];
  return [{ type: 'submit' }, { type: 'pass' }, { type: 'exchange' }];
}

export function getGameState(state, viewerId) {
  const racks = {};
  for (const [pid, tiles] of Object.entries(state.racks)) {
    if (pid === viewerId) racks[pid] = tiles;
    else racks[pid] = { hidden: true, count: tiles.length };
  }
  // Strip the raw bag (85+ tiles) — only send the count.
  const { bag, ...rest } = state;
  return { ...rest, racks, bagCount: bag.length };
}

export function isOver(state) {
  return state.status === 'over';
}

export function getResult(state) {
  return {
    winnerIds: state.winnerIds || [],
    winnerId: state.winnerIds?.[0] ?? null,
    draw: state.winnerIds?.length > 1,
    players: state.players,
  };
}