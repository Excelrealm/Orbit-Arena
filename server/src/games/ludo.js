import crypto from 'node:crypto';

export const GAME_ID = 'ludo';
export const DISPLAY_NAME = 'Ludo';
export const DESCRIPTION = 'Race four tokens home. Two dice, captures, and 2-color team mode.';
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const TAGS = ['2-4 Players', 'Classic', 'Casual'];
export const ESTIMATED_MINUTES = 10;
export const ACCENT = '#ffb454';

export const DEFAULT_SETTINGS = {
  twoColorMode: false,
  extraRollOnSix: false,
};

// Standard 52-cell Ludo track, clockwise from red's start.
export const LOOP = [
  [6,1], [6,2], [6,3], [6,4], [6,5],
  [5,6], [4,6], [3,6], [2,6], [1,6],
  [0,6], [0,7], [0,8],
  [1,8], [2,8], [3,8], [4,8], [5,8],
  [6,9], [6,10], [6,11], [6,12], [6,13], [6,14],
  [7,14],
  [8,14],
  [8,13], [8,12], [8,11], [8,10], [8,9],
  [9,8], [10,8], [11,8], [12,8], [13,8], [14,8],
  [14,7],
  [14,6],
  [13,6], [12,6], [11,6], [10,6], [9,6],
  [8,5], [8,4], [8,3], [8,2], [8,1], [8,0],
  [7,0],
  [6,0],
];

export const STARTS_BY_COLOR = { red: 0, green: 13, yellow: 26, blue: 39 };

export const HOME_COLS = {
  red:    [[7,1], [7,2], [7,3], [7,4], [7,5]],
  green:  [[1,7], [2,7], [3,7], [4,7], [5,7]],
  yellow: [[7,13], [7,12], [7,11], [7,10], [7,9]],
  blue:   [[13,7], [12,7], [11,7], [10,7], [9,7]],
};

// Intentionally empty — no safe squares. Any landing on an opponent token
// anywhere on the outer 52-cell track (including start/star squares) captures it.
export const SAFE_POSITIONS = [];

function colorsForPlayerCount(n) {
  if (n <= 2) return ['red', 'yellow'];
  if (n === 3) return ['red', 'green', 'yellow'];
  return ['red', 'green', 'yellow', 'blue'];
}

function buildPlayerColors(players, settings) {
  if (players.length === 2 && settings.twoColorMode) {
    return [
      ['red', 'yellow'],
      ['green', 'blue'],
    ];
  }
  return colorsForPlayerCount(players.length).map((c) => [c]);
}

export function createGame(players, options = {}) {
  const { playerColors: providedPlayerColors, ...restOptions } = options;
  const settings = { ...DEFAULT_SETTINGS, ...restOptions };
  const playerColors =
    Array.isArray(providedPlayerColors) &&
    providedPlayerColors.length === players.length
      ? providedPlayerColors
      : buildPlayerColors(players, settings);

  const colors = playerColors.flat();
  const colorOwner = {};
  const tokens = [];

  playerColors.forEach((cols, idx) => {
    const owner = players[idx];
    for (const color of cols) {
      colorOwner[color] = owner;
      for (let i = 0; i < 4; i++) {
        tokens.push({
          id: `${color}-${i}`,
          color,
          owner,
          state: 'base',
          steps: 0,
        });
      }
    }
  });

  return {
    game: GAME_ID,
    players,
    settings,
    playerColors,
    colors,
    colorOwner,
    tokens,
    turnIndex: 0,
    phase: 'roll',
    dice: null,
    remainingDice: [],
    validMoves: [],
    extraRollEarned: false,
    status: 'playing',
    winnerId: null,
    startedAt: Date.now(),
    moveSeq: 0,
    lastMove: null,
    rollSeq: 0,
    lastRoll: null,
    autoAdvanceAt: null,
  };
}

function tokenTrackPos(token) {
  return (STARTS_BY_COLOR[token.color] + token.steps) % 52;
}

function subsetsOfRemaining(remaining) {
  if (remaining.length === 0) return [];
  if (remaining.length === 1) return [[remaining[0]]];
  return [
    [remaining[0]],
    [remaining[1]],
    [remaining[0], remaining[1]],
  ];
}

function computeValidMoves(state, userId) {
  if (state.status !== 'playing') return [];
  if (state.phase !== 'move') return [];
  if (state.players[state.turnIndex] !== userId) return [];
  if (!state.dice || state.remainingDice.length === 0) return [];

  const subsets = subsetsOfRemaining(state.remainingDice);
  const moves = [];

  for (const token of state.tokens) {
    if (token.owner !== userId) continue;
    if (token.state === 'finished') continue;

    for (const subset of subsets) {
      const value = subset.reduce((sum, i) => sum + state.dice[i], 0);

      if (token.state === 'base') {
        if (subset.length === 1 && value === 6) {
          moves.push({
            tokenId: token.id,
            diceIndices: subset.slice(),
            value,
            fromBase: true,
            newSteps: 0,
          });
        } else if (subset.length === 2) {
          const hasSix = subset.some((i) => state.dice[i] === 6);
          if (hasSix) {
            const newSteps = value - 6;
            if (newSteps >= 0 && newSteps <= 56) {
              moves.push({
                tokenId: token.id,
                diceIndices: subset.slice(),
                value,
                fromBase: true,
                newSteps,
              });
            }
          }
        }
        continue;
      }

      const newSteps = token.steps + value;
      if (newSteps > 56) continue;

      moves.push({
        tokenId: token.id,
        diceIndices: subset.slice(),
        value,
        fromBase: false,
        newSteps,
      });
    }
  }

  return moves;
}

function endTurnOrExtra(state) {
  return {
    ...state,
    turnIndex: (state.turnIndex + 1) % state.players.length,
    phase: 'roll',
    dice: null,
    remainingDice: [],
    validMoves: [],
    extraRollEarned: false,
    autoAdvanceAt: null,
  };
}

function sameDiceIndices(a, b) {
  if (a.length !== b.length) return false;
  const sa = [...a].sort((x, y) => x - y).join(',');
  const sb = [...b].sort((x, y) => x - y).join(',');
  return sa === sb;
}

export function applyMove(state, userId, action) {
  if (state.status !== 'playing') return { ok: false, error: 'Game is over.' };

  const playerIdx = state.players.indexOf(userId);
  if (playerIdx === -1) return { ok: false, error: 'Not a player in this game.' };
  if (state.turnIndex !== playerIdx) return { ok: false, error: 'Not your turn.' };

  if (action?.type === 'roll') {
    if (state.phase !== 'roll') {
      return {
        ok: false,
        error: state.phase === 'no-moves' ? 'Turn is advancing…' : 'You already rolled.',
      };
    }

    const d1 = crypto.randomInt(1, 7);
    const d2 = crypto.randomInt(1, 7);
    const dice = [d1, d2];
    const remainingDice = [0, 1];
    const rollSeq = (state.rollSeq || 0) + 1;

    const baseState = {
      ...state,
      phase: 'move',
      dice,
      remainingDice,
      extraRollEarned: false,
      validMoves: [],
      lastMove: null,
      rollSeq,
    };

    const validMoves = computeValidMoves(baseState, userId);
    const lastRoll = {
      dice,
      by: userId,
      noMoves: validMoves.length === 0,
      at: Date.now(),
    };

    if (validMoves.length === 0) {
      return {
        ok: true,
        state: {
          ...baseState,
          phase: 'no-moves',
          validMoves: [],
          lastRoll,
          autoAdvanceAt: Date.now() + 1300,
        },
      };
    }

    return { ok: true, state: { ...baseState, lastRoll, validMoves } };
  }

  if (action?.type === 'move') {
    if (state.phase !== 'move') {
      return {
        ok: false,
        error:
          state.phase === 'no-moves'
            ? 'Turn is advancing…'
            : 'Roll the dice first.',
      };
    }

    const tokenId = action?.tokenId;
    const diceIndices = action?.diceIndices;

    if (!Array.isArray(diceIndices) || diceIndices.length === 0) {
      return { ok: false, error: 'Choose which dice to use.' };
    }

    const unique = new Set(diceIndices);
    if (unique.size !== diceIndices.length) {
      return { ok: false, error: 'Duplicate dice selected.' };
    }

    if (!diceIndices.every((i) => state.remainingDice.includes(i))) {
      return { ok: false, error: 'That die has already been used.' };
    }

    const match = (state.validMoves || []).find(
      (m) =>
        m.tokenId === tokenId &&
        sameDiceIndices(m.diceIndices, diceIndices)
    );

    if (!match) return { ok: false, error: 'That move is not valid.' };

    const tokens = state.tokens.map((t) => ({ ...t }));
    const token = tokens.find((t) => t.id === tokenId);
    if (!token) return { ok: false, error: 'Token not found.' };

    if (token.state === 'base') {
      token.state = 'active';
      token.steps = match.newSteps ?? 0;
    } else {
      token.steps += match.value;
      if (token.steps === 56) token.state = 'finished';
    }

    const capturedIds = [];
    let capturedPos = null;
    if (token.state === 'active' && token.steps <= 50) {
      const pos = tokenTrackPos(token);
      if (!SAFE_POSITIONS.includes(pos)) {
        for (const other of tokens) {
          if (other.owner === userId) continue;
          if (other.state !== 'active' || other.steps > 50) continue;
          if (tokenTrackPos(other) === pos) {
            other.state = 'base';
            other.steps = 0;
            capturedIds.push(other.id);
            capturedPos = pos;
          }
        }
      }
    }

    const moveSeq = (state.moveSeq || 0) + 1;
    const lastMove = {
      moveSeq,
      by: userId,
      tokenId,
      value: match.value,
      fromBase: !!match.fromBase,
      newSteps: token.steps,
      captured: capturedIds,
      capturedPos,
      at: Date.now(),
    };

    const remainingAfter = state.remainingDice.filter(
      (i) => !diceIndices.includes(i)
    );

    const myTokens = tokens.filter((t) => t.owner === userId);
    const won = myTokens.length > 0 && myTokens.every((t) => t.state === 'finished');

    if (won) {
      return {
        ok: true,
        state: {
          ...state,
          tokens,
          status: 'over',
          winnerId: userId,
          phase: 'roll',
          dice: null,
          remainingDice: [],
          validMoves: [],
          extraRollEarned: false,
          autoAdvanceAt: null,
          moveSeq,
          lastMove,
        },
      };
    }

    const nextState = {
      ...state,
      tokens,
      remainingDice: remainingAfter,
      phase: 'move',
      validMoves: [],
      moveSeq,
      lastMove,
    };

    if (remainingAfter.length === 0) {
      return { ok: true, state: endTurnOrExtra(nextState) };
    }

    const validMoves = computeValidMoves(
      { ...nextState, phase: 'move', remainingDice: remainingAfter },
      userId
    );

    if (validMoves.length === 0) {
      return {
        ok: true,
        state: {
          ...nextState,
          phase: 'no-moves',
          validMoves: [],
          lastRoll: {
            dice: state.dice,
            by: userId,
            noMoves: true,
            at: Date.now(),
          },
          autoAdvanceAt: Date.now() + 1300,
        },
      };
    }

    return { ok: true, state: { ...nextState, validMoves } };
  }

  if (action?.type === 'advance') {
    if (state.phase !== 'no-moves') {
      return { ok: false, error: 'Nothing to advance.' };
    }
    return { ok: true, state: endTurnOrExtra(state) };
  }

  return { ok: false, error: 'Unknown action.' };
}

export function getValidMoves(state, userId) {
  if (state.status !== 'playing') return [];
  const playerIdx = state.players.indexOf(userId);
  if (playerIdx === -1 || state.turnIndex !== playerIdx) return [];
  return (state.validMoves || []).map((m) => ({ type: 'move', ...m }));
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
    draw: false,
    players: state.players,
  };
}