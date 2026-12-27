import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../AuthContext';
import { getSocket } from '../socket';

const SIZE = 15;

const LOOP = [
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

const STARTS_BY_COLOR = { red: 0, green: 13, yellow: 26, blue: 39 };

const HOME_COLS = {
  red:    [[7,1], [7,2], [7,3], [7,4], [7,5]],
  green:  [[1,7], [2,7], [3,7], [4,7], [5,7]],
  yellow: [[7,13], [7,12], [7,11], [7,10], [7,9]],
  blue:   [[13,7], [12,7], [11,7], [10,7], [9,7]],
};

// No safe squares — any token landing on an opponent captures it.
const SAFE_POSITIONS = new Set();

const COLOR_HEX = {
  red: '#dc2626',
  green: '#16a34a',
  yellow: '#eab308',
  blue: '#2563eb',
};

const COLOR_GRADIENT = {
  red:    'radial-gradient(circle at 35% 30%, #fecaca 0%, #f87171 35%, #dc2626 70%, #7f1d1d 100%)',
  green:  'radial-gradient(circle at 35% 30%, #bbf7d0 0%, #4ade80 35%, #16a34a 70%, #14532d 100%)',
  yellow: 'radial-gradient(circle at 35% 30%, #fef08a 0%, #fde047 35%, #eab308 70%, #854d0e 100%)',
  blue:   'radial-gradient(circle at 35% 30%, #bfdbfe 0%, #60a5fa 35%, #2563eb 70%, #1e3a8a 100%)',
};

const BASE_SPECS = {
  red:    { row: 0, col: 0 },
  green:  { row: 0, col: 9 },
  yellow: { row: 9, col: 9 },
  blue:   { row: 9, col: 0 },
};

const BASE_SLOTS = [
  { row: 1.5, col: 1.5 },
  { row: 1.5, col: 3.5 },
  { row: 3.5, col: 1.5 },
  { row: 3.5, col: 3.5 },
];

function tokenCoords(token) {
  if (token.state === 'base') return null;
  if (token.state === 'finished') return [7, 7];
  if (token.steps <= 50) {
    const pos = (STARTS_BY_COLOR[token.color] + token.steps) % 52;
    return LOOP[pos];
  }
  const cells = HOME_COLS[token.color];
  const idx = Math.min(token.steps - 51, cells.length - 1);
  return cells[idx];
}

function tokenXY(token) {
  if (token.state === 'base') {
    const base = BASE_SPECS[token.color];
    const slotIdx = parseInt(token.id.split('-')[1], 10) % 4;
    const slot = BASE_SLOTS[slotIdx];
    return { x: base.col + slot.col + 0.5, y: base.row + slot.row + 0.5 };
  }
  const coords = tokenCoords(token);
  if (!coords) return { x: 0, y: 0 };
  return { x: coords[1] + 0.5, y: coords[0] + 0.5 };
}

function sameIndices(a, b) {
  if (a.length !== b.length) return false;
  const sa = [...a].sort((x, y) => x - y).join(',');
  const sb = [...b].sort((x, y) => x - y).join(',');
  return sa === sb;
}

function playCaptureSound() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(220, ctx.currentTime + 0.18);
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.24);
    setTimeout(() => ctx.close(), 400);
  } catch {}
}

export default function LudoBoard({ room }) {
  const { user } = useAuth();
  const socket = getSocket();
  const g = room.game;

  const myTurn = g.status === 'playing' && g.players[g.turnIndex] === user.id;
  const activeColorSet = useMemo(() => new Set(g.colors || []), [g.colors]);
  const currentPlayerColors = g.playerColors?.[g.turnIndex] || [];
  const myColors = g.playerColors?.[g.players.indexOf(user.id)] || [];
  const colorName = (c) => c.charAt(0).toUpperCase() + c.slice(1);

  const dice = g.dice || [];
  const remainingDice = g.remainingDice || [];
  const validMoves = g.validMoves || [];

  const [selectedDice, setSelectedDice] = useState(new Set());
  const [pendingTokenId, setPendingTokenId] = useState(null);
  const [error, setError] = useState('');
  const [movingIds, setMovingIds] = useState(new Set());
  const [capturedIds, setCapturedIds] = useState(new Set());
  const [spinDice, setSpinDice] = useState(false);

  const prevPosRef = useRef({});
  const lastSeqRef = useRef(0);
  const prevDiceLenRef = useRef(0);

  useEffect(() => {
    setPendingTokenId(null);
    if (g.status === 'playing' && g.phase === 'move' && myTurn) {
      if (remainingDice.length === 1) {
        setSelectedDice(new Set(remainingDice));
      } else {
        setSelectedDice(new Set());
      }
    } else {
      setSelectedDice(new Set());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [g.turnIndex, g.phase, g.status, myTurn, remainingDice.join(','), dice.join(',')]);

  useEffect(() => {
    const moving = new Set();
    for (const t of g.tokens) {
      const cur = JSON.stringify(tokenXY(t));
      if (prevPosRef.current[t.id] && prevPosRef.current[t.id] !== cur) {
        moving.add(t.id);
      }
      prevPosRef.current[t.id] = cur;
    }
    if (moving.size > 0) {
      setMovingIds(moving);
      const timer = setTimeout(() => setMovingIds(new Set()), 550);
      return () => clearTimeout(timer);
    }
  }, [g.tokens]);

  useEffect(() => {
    const seq = g.moveSeq || 0;
    if (seq === lastSeqRef.current) return;
    lastSeqRef.current = seq;
    const captured = g.lastMove?.captured || [];
    if (captured.length > 0) {
      setCapturedIds(new Set(captured));
      playCaptureSound();
      const timer = setTimeout(() => setCapturedIds(new Set()), 800);
      return () => clearTimeout(timer);
    }
  }, [g.moveSeq, g.lastMove]);

  // Brief dice spin when a fresh roll lands (dice goes 0 -> 2).
  useEffect(() => {
    const len = dice.length;
    if (len === 2 && prevDiceLenRef.current !== 2) {
      setSpinDice(true);
      prevDiceLenRef.current = len;
      const t = setTimeout(() => setSpinDice(false), 500);
      return () => clearTimeout(t);
    }
    prevDiceLenRef.current = len;
  }, [dice.length]);

  const cellTokens = useMemo(() => {
    const map = new Map();
    for (const t of g.tokens) {
      if (t.state === 'base') continue;
      const coords = tokenCoords(t);
      if (!coords) continue;
      const key = `${coords[0]},${coords[1]}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(t);
    }
    return map;
  }, [g.tokens]);

  function emitMove(tokenId, diceIndices) {
    if (!myTurn || g.phase !== 'move') return;
    setError('');
    setPendingTokenId(null);
    socket.emit(
      'game:move',
      { type: 'move', tokenId, diceIndices },
      (res) => {
        if (res?.error) setError(res.error);
      }
    );
  }

  function roll() {
    if (!myTurn || g.phase !== 'roll') return;
    setError('');
    setPendingTokenId(null);
    socket.emit('game:move', { type: 'roll' }, (res) => {
      if (res?.error) setError(res.error);
    });
  }

  function toggleDie(index) {
    if (!myTurn || g.phase !== 'move' || !remainingDice.includes(index)) return;
    setPendingTokenId(null);
    setSelectedDice((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  }

  function handleTokenClick(token, candidates, autoMove) {
    if (!myTurn || g.phase !== 'move') return;

    if (selectedDice.size > 0) {
      if (autoMove) {
        emitMove(token.id, autoMove.diceIndices);
      } else {
        setError(
          token.state === 'base'
            ? 'Need a 6 to leave base with that die combination.'
            : 'That die combination cannot move this token.'
        );
      }
      return;
    }

    if (candidates.length === 1) {
      emitMove(token.id, candidates[0].diceIndices);
    } else if (candidates.length > 1) {
      setPendingTokenId(token.id);
    }
  }

  const startColorByPos = useMemo(() => {
    const m = new Map();
    for (const [color, pos] of Object.entries(STARTS_BY_COLOR)) m.set(pos, color);
    return m;
  }, []);

  const trackCells = LOOP.map(([r, c], i) => ({
    row: r,
    col: c,
    index: i,
    safe: SAFE_POSITIONS.has(i),
    startColor: startColorByPos.get(i) || null,
  }));

  const homeCells = [];
  for (const [color, arr] of Object.entries(HOME_COLS)) {
    arr.forEach(([r, c], i) => {
      homeCells.push({
        row: r,
        col: c,
        color,
        index: i,
        active: activeColorSet.has(color),
      });
    });
  }

  const pendingCandidates = pendingTokenId
    ? validMoves.filter(
        (m) =>
          m.tokenId === pendingTokenId &&
          m.diceIndices.every((i) => remainingDice.includes(i))
      )
    : [];

  const uniquePending = pendingCandidates.filter(
    (m, i, arr) =>
      arr.findIndex(
        (x) => x.value === m.value && x.diceIndices.length === m.diceIndices.length
      ) === i
  );

  return (
    <main className="ludo-game">
      <div className="ludo-players-strip">
        {room.players.map((p) => {
          const idx = g.players.indexOf(p.userId);
          const colors = g.playerColors?.[idx] || [];
          const isActive =
            g.status === 'playing' && g.players[g.turnIndex] === p.userId;
          const colorNames = colors.map(colorName).join(' + ');
          return (
            <div
              key={p.userId}
              className={`ludo-player-chip ${isActive ? 'active' : ''}`}
            >
              <span className="ludo-color-dots">
                {colors.map((c) => (
                  <span
                    key={c}
                    className="ludo-color-dot"
                    style={{ background: COLOR_HEX[c] }}
                  />
                ))}
              </span>
              <span className="ludo-player-name">{p.username}</span>
              {p.userId === user.id && <span className="ludo-you-badge">You</span>}
              {colorNames && <span className="ludo-player-colors">{colorNames}</span>}
              {!p.connected && <span className="ludo-conn">Reconnecting…</span>}
            </div>
          );
        })}
      </div>

      {myColors.length > 0 && (
        <div className="ludo-my-colors">
          You are playing: <strong>{myColors.map(colorName).join(' + ')}</strong>
        </div>
      )}

      {room.players.some((p) => p.connected === false) && (
        <div className="banner warn">
          A player disconnected — waiting for them to reconnect…
        </div>
      )}

      <div className="ludo-board-wrap">
        <div className="ludo-board">
          {trackCells.map((cell) => (
            <div
              key={`t-${cell.index}`}
              className={`ludo-cell ludo-cell-track ${cell.safe ? 'safe' : ''} ${
                cell.startColor ? `start start-${cell.startColor}` : ''
              }`}
              style={{ gridRow: cell.row + 1, gridColumn: cell.col + 1 }}
            />
          ))}

          {homeCells.map((cell) => (
            <div
              key={`h-${cell.color}-${cell.index}`}
              className={`ludo-cell ludo-cell-home home-${cell.color} ${
                cell.active ? '' : 'home-inactive'
              }`}
              style={{ gridRow: cell.row + 1, gridColumn: cell.col + 1 }}
            />
          ))}

          {Object.entries(BASE_SPECS).map(([color, spec]) => {
            const active = activeColorSet.has(color);
            const isCurrent = currentPlayerColors.includes(color);
            const isMine = myColors.includes(color);
            return (
              <div
                key={`base-${color}`}
                className={`ludo-base base-${color} ${
                  active ? '' : 'base-inactive'
                } ${isCurrent ? 'base-active' : ''} ${isMine ? 'base-mine' : ''}`}
                style={{
                  gridRow: `${spec.row + 1} / span 6`,
                  gridColumn: `${spec.col + 1} / span 6`,
                }}
              >
                <div className="ludo-base-inner">
                  {[0, 1, 2, 3].map((i) => (
                    <div key={i} className="ludo-base-slot" />
                  ))}
                </div>
              </div>
            );
          })}

          <div
            className="ludo-center"
            style={{ gridRow: '7 / span 3', gridColumn: '7 / span 3' }}
          >
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <polygon
                points="0,0 50,50 0,100"
                fill="#dc2626"
                opacity={activeColorSet.has('red') ? 1 : 0.35}
              />
              <polygon
                points="0,0 100,0 50,50"
                fill="#16a34a"
                opacity={activeColorSet.has('green') ? 1 : 0.35}
              />
              <polygon
                points="100,0 100,100 50,50"
                fill="#eab308"
                opacity={activeColorSet.has('yellow') ? 1 : 0.35}
              />
              <polygon
                points="0,100 100,100 50,50"
                fill="#2563eb"
                opacity={activeColorSet.has('blue') ? 1 : 0.35}
              />
            </svg>
          </div>

          <div
            className="ludo-tokens-layer"
            style={{ gridRow: '1 / span 15', gridColumn: '1 / span 15' }}
          >
            {g.tokens.map((t) => {
              const { x, y } = tokenXY(t);
              const coords = tokenCoords(t);
              const key = coords ? `${coords[0]},${coords[1]}` : null;
              const group = key ? cellTokens.get(key) || [] : [];
              const groupCount = group.length;
              const groupIdx = group.findIndex((x) => x.id === t.id);

              let ox = 0;
              let oy = 0;
              let scale = 1;
              if (groupCount > 1) {
                const angle = (groupIdx / groupCount) * Math.PI * 2;
                ox = Math.cos(angle) * 0.24;
                oy = Math.sin(angle) * 0.24;
                scale = 0.74;
              }

              const candidates =
                myTurn && g.phase === 'move'
                  ? validMoves.filter(
                      (m) =>
                        m.tokenId === t.id &&
                        m.diceIndices.every((i) => remainingDice.includes(i))
                    )
                  : [];

              let autoMove = null;
              let canMove = false;

              if (candidates.length > 0) {
                if (selectedDice.size > 0) {
                  const selectedArr = [...selectedDice];
                  autoMove =
                    candidates.find((m) =>
                      sameIndices(m.diceIndices, selectedArr)
                    ) || null;
                  canMove = !!autoMove;
                } else {
                  canMove = true;
                }
              }

              const isPending = pendingTokenId === t.id;
              const isMoving = movingIds.has(t.id);
              const isCaptured = capturedIds.has(t.id);

              return (
                <button
                  key={t.id}
                  type="button"
                  className={`ludo-token ${canMove ? 'can-move' : ''} ${
                    isPending ? 'pending-choice' : ''
                  } ${isMoving ? 'moving' : ''} ${
                    t.state === 'finished' ? 'finished' : ''
                  } ${isCaptured ? 'captured' : ''}`}
                  style={{
                    left: `${((x + ox) / SIZE) * 100}%`,
                    top: `${((y + oy) / SIZE) * 100}%`,
                    background: COLOR_GRADIENT[t.color],
                    transform: `translate(-50%, -50%) scale(${scale})`,
                    zIndex: canMove ? 10 : 5,
                  }}
                  onClick={() => handleTokenClick(t, candidates, autoMove)}
                  disabled={!canMove}
                  aria-label={`${t.color} token ${t.id}`}
                />
              );
            })}
          </div>
        </div>
      </div>

      <div className="ludo-dice-bar">
        <div className="ludo-dice-pair">
          {[0, 1].map((idx) => {
            const value = dice[idx];
            const used = dice.length > 0 && !remainingDice.includes(idx);
            const selected = selectedDice.has(idx);
            const clickable =
              myTurn && g.phase === 'move' && remainingDice.includes(idx);

            return (
              <button
                key={idx}
                type="button"
                className={`ludo-die-slot ${used ? 'used' : ''} ${
                  selected ? 'selected' : ''
                } ${clickable ? 'clickable' : ''} ${
                  spinDice ? 'rolling' : ''
                }`}
                onClick={() => toggleDie(idx)}
                disabled={!clickable}
                aria-label={value ? `Die ${value}` : 'Die'}
              >
                {value ? (
                  <Die value={value} />
                ) : (
                  <span className="ludo-dice-empty">–</span>
                )}
                {used && <span className="ludo-dice-check">✓</span>}
              </button>
            );
          })}
        </div>

        <div className="ludo-dice-actions">
          {myTurn && g.phase === 'roll' && (
            <button className="btn btn-primary ludo-roll-btn" onClick={roll}>
              Roll dice
            </button>
          )}

          {myTurn && g.phase === 'move' && (
            <span className="muted small ludo-hint">
              {selectedDice.size === 0
                ? 'Tap a glowing token, or select dice first'
                : `Using ${[...selectedDice]
                    .sort()
                    .map((i) => dice[i])
                    .join(' + ')}`}
            </span>
          )}

          {g.phase === 'no-moves' && (
            <span className="muted small ludo-hint ludo-no-moves">
              {myTurn
                ? `No legal moves for ${(g.lastRoll?.dice || dice).join(' + ')} — passing turn…`
                : 'Waiting for the next player…'}
            </span>
          )}

          {!myTurn && g.status === 'playing' && g.phase !== 'no-moves' && (
            <span className="muted small ludo-hint">
              Waiting for the next player…
            </span>
          )}

          {g.status === 'over' && (
            <span className="muted small ludo-hint">Game over</span>
          )}
        </div>

        {uniquePending.length > 0 && (
          <div className="ludo-choice-row">
            <span className="muted small">Choose dice for token:</span>
            {uniquePending.map((m, idx) => {
              const label =
                m.diceIndices.length === 2
                  ? `Both (${m.diceIndices.map((i) => dice[i]).join(' + ')})`
                  : `Use ${dice[m.diceIndices[0]]}`;
              return (
                <button
                  key={idx}
                  type="button"
                  className="btn btn-sm"
                  onClick={() => emitMove(pendingTokenId, m.diceIndices)}
                >
                  {label}
                </button>
              );
            })}
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => setPendingTokenId(null)}
            >
              Cancel
            </button>
          </div>
        )}

        {error && <p className="error small ludo-error">{error}</p>}
      </div>
    </main>
  );
}

function Die({ value }) {
  const layouts = {
    1: [[1, 1]],
    2: [[0, 0], [2, 2]],
    3: [[0, 0], [1, 1], [2, 2]],
    4: [[0, 0], [0, 2], [2, 0], [2, 2]],
    5: [[0, 0], [0, 2], [1, 1], [2, 0], [2, 2]],
    6: [[0, 0], [0, 2], [1, 0], [1, 2], [2, 0], [2, 2]],
  };
  const dots = layouts[value] || [];
  return (
    <div className="die-face">
      {[0, 1, 2].map((r) =>
        [0, 1, 2].map((c) => {
          const on = dots.some(([dr, dc]) => dr === r && dc === c);
          return (
            <span key={`${r}-${c}`} className={`die-pip ${on ? 'on' : ''}`} />
          );
        })
      )}
    </div>
  );
}