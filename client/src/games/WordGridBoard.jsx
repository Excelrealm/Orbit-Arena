import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../AuthContext';
import { getSocket } from '../socket';

const SIZE = 15;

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

const MULT_LABEL = { DLS: 'DL', TLS: 'TL', DWS: 'DW', TWS: 'TW' };
const MULT_CLASS = { DLS: 'wg-dl', TLS: 'wg-tl', DWS: 'wg-dw', TWS: 'wg-tw' };

function shuffleArray(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Client-side score preview. Mirrors server scoring logic (excluding word
 * validation — the server remains authoritative on submit).
 */
function previewScore(board, placements, rack) {
  if (placements.length === 0) return 0;

  const rackById = new Map(rack.map((t) => [t.id, t]));
  const temp = board.slice();
  const newSet = new Set();

  for (const p of placements) {
    const tile = rackById.get(p.tileId);
    temp[p.row * SIZE + p.col] = {
      letter: p.letter || tile?.letter || '?',
      value: tile?.value || 0,
      isNew: true,
    };
    newSet.add(`${p.row},${p.col}`);
  }

  const letterAt = (b, r, c) => {
    if (r < 0 || r >= SIZE || c < 0 || c >= SIZE) return null;
    return b[r * SIZE + c]?.letter || null;
  };

  const findWord = (r, c, dr, dc) => {
    let sr = r, sc = c;
    while (letterAt(temp, sr - dr, sc - dc)) { sr -= dr; sc -= dc; }
    const cells = [];
    let rr = sr, cc = sc;
    while (letterAt(temp, rr, cc)) {
      cells.push([rr, cc]);
      rr += dr; cc += dc;
    }
    return cells;
  };

  const seen = new Set();
  let total = 0;

  for (const p of placements) {
    for (const [dr, dc] of [[0, 1], [1, 0]]) {
      const cells = findWord(p.row, p.col, dr, dc);
      if (cells.length < 2) continue;
      const key = cells.map(([r, c]) => `${r},${c}`).sort().join('|');
      if (seen.has(key)) continue;
      seen.add(key);

      let wordScore = 0;
      let wordMult = 1;
      for (const [r, c] of cells) {
        const cell = temp[r * SIZE + c];
        let letterScore = cell.value || 0;
        if (newSet.has(`${r},${c}`)) {
          const mult = MULT[r * SIZE + c];
          if (mult === 'DLS') letterScore *= 2;
          else if (mult === 'TLS') letterScore *= 3;
          else if (mult === 'DWS') wordMult *= 2;
          else if (mult === 'TWS') wordMult *= 3;
        }
        wordScore += letterScore;
      }
      total += wordScore * wordMult;
    }
  }

  if (placements.length === 7) total += 50;
  return total;
}

export default function WordGridBoard({ room }) {
  const { user } = useAuth();
  const socket = getSocket();
  const g = room.game;

  const myTurn = g.status === 'playing' && g.players[g.turnIndex] === user.id;
  const myRack = g.racks?.[user.id] || [];

  const [placements, setPlacements] = useState([]);
  const [selectedTileId, setSelectedTileId] = useState(null);
  const [swapMode, setSwapMode] = useState(false);
  const [swapSelection, setSwapSelection] = useState(() => new Set());
  const [rackOrder, setRackOrder] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Keep local rack order in sync with server rack.
  useEffect(() => {
    const ids = new Set(myRack.map((t) => t.id));
    setRackOrder((prev) => {
      const kept = prev.filter((id) => ids.has(id));
      const keptSet = new Set(kept);
      const added = myRack.filter((t) => !keptSet.has(t.id)).map((t) => t.id);
      return [...kept, ...added];
    });
  }, [myRack]);

  // Clear turn-local state when it's no longer my turn.
  useEffect(() => {
    if (!myTurn) {
      setPlacements([]);
      setSelectedTileId(null);
      setSwapMode(false);
      setSwapSelection(new Set());
    }
  }, [myTurn]);

  const placedMap = useMemo(() => {
    const m = new Map();
    for (const p of placements) m.set(`${p.row},${p.col}`, p);
    return m;
  }, [placements]);

  const placedTileIds = useMemo(
    () => new Set(placements.map((p) => p.tileId)),
    [placements]
  );

  const orderedRack = useMemo(() => {
    const byId = new Map(myRack.map((t) => [t.id, t]));
    const seen = new Set();
    const out = [];
    for (const id of rackOrder) {
      if (byId.has(id) && !seen.has(id)) {
        out.push(byId.get(id));
        seen.add(id);
      }
    }
    for (const t of myRack) {
      if (!seen.has(t.id)) out.push(t);
    }
    return out;
  }, [myRack, rackOrder]);

  const aligned = useMemo(() => {
    if (placements.length <= 1) return true;
    const rows = new Set(placements.map((p) => p.row));
    const cols = new Set(placements.map((p) => p.col));
    return rows.size === 1 || cols.size === 1;
  }, [placements]);

  const score = useMemo(
    () => (aligned ? previewScore(g.board, placements, myRack) : 0),
    [g.board, placements, myRack, aligned]
  );

  function clickCell(row, col) {
    if (!myTurn || swapMode) return;
    const key = `${row},${col}`;
    const boardCell = g.board[row * SIZE + col];
    if (boardCell) return;

    if (placedMap.has(key)) {
      setPlacements((prev) => prev.filter((p) => !(p.row === row && p.col === col)));
      return;
    }
    if (!selectedTileId) return;
    const tile = myRack.find((t) => t.id === selectedTileId);
    if (!tile) return;

    setError('');
    setPlacements((prev) => [
      ...prev,
      { row, col, tileId: tile.id, letter: tile.isBlank ? '' : tile.letter },
    ]);
    setSelectedTileId(null);
  }

  function clickRack(tile) {
    if (!myTurn) return;
    if (placedTileIds.has(tile.id)) return;

    if (swapMode) {
      setSwapSelection((prev) => {
        const next = new Set(prev);
        if (next.has(tile.id)) next.delete(tile.id);
        else next.add(tile.id);
        return next;
      });
      return;
    }

    setSelectedTileId((prev) => (prev === tile.id ? null : tile.id));
  }

  function recallAll() {
    setPlacements([]);
    setSelectedTileId(null);
    setError('');
  }

  function shuffleRack() {
    setRackOrder(shuffleArray(orderedRack.map((t) => t.id)));
  }

  function toggleSwapMode() {
    if (!myTurn) return;
    setSwapMode((m) => !m);
    setSwapSelection(new Set());
    setSelectedTileId(null);
    setError('');
  }

  function confirmSwap() {
    if (!myTurn || swapSelection.size === 0 || busy) return;
    if (g.bagCount < swapSelection.size) {
      setError('Not enough tiles left in the bag to swap that many.');
      return;
    }
    setBusy(true);
    setError('');
    socket.emit(
      'game:move',
      { type: 'exchange', tileIds: [...swapSelection] },
      (res) => {
        setBusy(false);
        if (res?.error) return setError(res.error);
        setSwapMode(false);
        setSwapSelection(new Set());
      }
    );
  }

  function submit() {
    if (!myTurn || placements.length === 0 || busy) return;
    setBusy(true);
    setError('');
    socket.emit('game:move', { type: 'submit', placements }, (res) => {
      setBusy(false);
      if (res?.error) return setError(res.error);
      setPlacements([]);
      setSelectedTileId(null);
    });
  }

  function pass() {
    if (!myTurn) return;
    socket.emit('game:move', { type: 'pass' }, (res) => {
      if (res?.error) setError(res.error);
      else { setPlacements([]); setSelectedTileId(null); }
    });
  }

  const canPlay = myTurn && placements.length > 0 && aligned && !busy;
  const playLabel =
    placements.length === 0
      ? 'Play Word'
      : aligned
        ? `Play (+${score})`
        : 'Play Word';

  return (
    <main className="wordgrid-game">
      <div className="wg-players-strip">
        {room.players.map((p) => {
          const isMe = p.userId === user.id;
          const isActive = g.status === 'playing' && g.players[g.turnIndex] === p.userId;
          const playerScore = g.scores[p.userId] ?? 0;
          return (
            <div
              key={p.userId}
              className={`wg-player-chip ${isActive ? 'active' : ''} ${isMe ? 'me' : ''}`}
            >
              {isActive && <span className="wg-active-dot" />}
              <span className="wg-player-name">
                {p.username}
                {isMe && <span className="wg-you-tag"> (you)</span>}
              </span>
              <span className="wg-player-score">{playerScore}</span>
            </div>
          );
        })}
      </div>

      <div className={`wg-board-wrap ${swapMode ? 'swap-active' : ''}`}>
        <div className="wg-board">
          {Array.from({ length: SIZE * SIZE }, (_, i) => {
            const row = Math.floor(i / SIZE);
            const col = i % SIZE;
            const key = `${row},${col}`;
            const boardCell = g.board[i];
            const placed = placedMap.get(key);
            const mult = MULT[i];
            const isCenter = row === 7 && col === 7;
            const clickable = myTurn && !swapMode && !boardCell;

            let cls = 'wg-cell';
            let content = null;

            if (boardCell) {
              cls += ' wg-locked';
              content = (
                <>
                  <span className="wg-letter">{boardCell.letter}</span>
                  <span className="wg-value">{boardCell.value}</span>
                </>
              );
            } else if (placed) {
              cls += ' wg-pending';
              const tile = myRack.find((t) => t.id === placed.tileId);
              content = (
                <>
                  <span className="wg-letter">{placed.letter || '★'}</span>
                  <span className="wg-value">{tile?.value ?? 0}</span>
                </>
              );
            } else if (isCenter) {
              cls += ' wg-center';
              content = <span className="wg-star">★</span>;
            } else if (mult) {
              cls += ` wg-mult ${MULT_CLASS[mult]}`;
              content = <span className="wg-mult-label">{MULT_LABEL[mult]}</span>;
            }

            return (
              <button
                key={i}
                type="button"
                className={cls}
                onClick={() => clickCell(row, col)}
                disabled={!clickable && !placedMap.has(key)}
                aria-label={`Cell ${row + 1}, ${col + 1}`}
              >
                {content}
              </button>
            );
          })}
        </div>
      </div>

      <div className="wg-controls">
        <div className="wg-controls-row">
          <button
            className="btn btn-sm"
            onClick={recallAll}
            disabled={placements.length === 0}
          >
            Recall
          </button>
          <button
            className="btn btn-sm"
            onClick={shuffleRack}
            disabled={orderedRack.length < 2}
          >
            Shuffle
          </button>
          <button
            className={`btn btn-sm ${swapMode ? 'btn-primary' : ''}`}
            onClick={toggleSwapMode}
            disabled={!myTurn || g.bagCount === 0}
          >
            {swapMode ? 'Cancel swap' : 'Swap'}
          </button>
          <span className="wg-bag-count">
            Tiles left: <strong>{g.bagCount}</strong>
          </span>
        </div>

        <div className="wg-rack">
          {orderedRack.map((tile) => {
            const used = placedTileIds.has(tile.id);
            const selected = selectedTileId === tile.id;
            const swapSel = swapSelection.has(tile.id);
            return (
              <button
                key={tile.id}
                type="button"
                className={`wg-tile ${used ? 'used' : ''} ${selected ? 'selected' : ''} ${swapSel ? 'swap-selected' : ''}`}
                onClick={() => clickRack(tile)}
                disabled={used || !myTurn}
                aria-label={`Tile ${tile.isBlank ? 'blank' : tile.letter}`}
              >
                <span className="wg-tile-letter">{tile.isBlank ? '★' : tile.letter}</span>
                <span className="wg-tile-value">{tile.value}</span>
              </button>
            );
          })}
        </div>

        <div className="wg-controls-row wg-play-row">
          {swapMode ? (
            <button
              className="btn btn-primary btn-lg wg-play-btn"
              onClick={confirmSwap}
              disabled={swapSelection.size === 0 || busy}
            >
              {swapSelection.size === 0
                ? 'Select tiles to swap'
                : `Swap (${swapSelection.size})`}
            </button>
          ) : (
            <>
              <button
                className="btn btn-ghost btn-sm"
                onClick={pass}
                disabled={!myTurn || placements.length > 0 || busy}
              >
                Pass
              </button>
              <button
                className="btn btn-primary btn-lg wg-play-btn"
                onClick={submit}
                disabled={!canPlay}
              >
                {playLabel}
              </button>
            </>
          )}
        </div>

        {error && <p className="error wg-error">{error}</p>}

        <p className="wg-hint muted small">
          {!myTurn && g.status === 'playing' &&
            `Waiting for ${room.players.find((p) => p.userId === g.players[g.turnIndex])?.username || 'opponent'}…`}
          {myTurn && !swapMode && placements.length === 0 &&
            'Select a tile, then tap a board cell.'}
          {myTurn && !swapMode && placements.length > 0 && !aligned &&
            'Tiles must line up in one row or column.'}
          {myTurn && !swapMode && placements.length > 0 && aligned &&
            'Tap a placed tile to recall it, or hit Play.'}
          {myTurn && swapMode &&
            'Tap tiles to mark for exchange, then confirm.'}
          {g.status === 'over' && 'Game over.'}
        </p>
      </div>
    </main>
  );
}