import { useAuth } from '../AuthContext';
import { getSocket } from '../socket';

export default function FourInARowBoard({ room }) {
  const { user } = useAuth();
  const socket = getSocket();
  const g = room.game;

  const me = room.players.find((p) => p.userId === user.id);
  const opponent = room.players.find((p) => p.userId !== user.id);
  const isOver = g.status === 'over';
  const myTurn = g.status === 'playing' && g.players[g.turnIndex] === user.id;
  const myColor = g.players[0] === user.id ? 'p1' : 'p2';
  const winSet = new Set(g.winLine || []);

  function play(column) {
    if (g.status !== 'playing' || !myTurn) return;
    socket.emit('game:move', { column });
  }

  return (
    <main className="wrap stack gap-16 game">
      <div className="hud row space-between">
        <div className="row gap-12">
          <div className="stack">
            <strong>{me?.username}</strong>
            {!isOver && (
              <span className={`muted small ${myTurn ? 'turn-active' : ''}`}>
                {myTurn ? 'Your turn' : 'Waiting…'}
              </span>
            )}
          </div>
        </div>

        {!isOver && (
          <div className="turn-pill">
            {myTurn ? 'Your move' : "Opponent's move"}
          </div>
        )}

        <div className="stack end">
          <strong>{opponent?.username ?? 'Opponent'}</strong>
          {!isOver && (
            <span className="muted small">
              {opponent?.connected === false
                ? 'Reconnecting…'
                : myTurn
                  ? 'Waiting'
                  : 'Their turn'}
            </span>
          )}
        </div>
      </div>

      {!isOver && opponent?.connected === false && (
        <div className="banner warn">
          Opponent disconnected — waiting for them to reconnect…
        </div>
      )}

      <div className={`board ${isOver ? 'board-readonly' : ''}`}>
        {Array.from({ length: 7 }, (_, col) => (
          <button
            key={col}
            className="board-col"
            onClick={() => play(col)}
            disabled={isOver || !myTurn}
            aria-label={`Drop piece in column ${col + 1}`}
          >
            {Array.from({ length: 6 }, (_, row) => {
              const idx = row * 7 + col;
              const v = g.board[idx];
              const cls = v ? (g.players[0] === v ? 'p1' : 'p2') : '';
              return (
                <span
                  key={row}
                  className={`cell ${cls} ${winSet.has(idx) ? 'win' : ''}`}
                />
              );
            })}
          </button>
        ))}
      </div>

      {!isOver && (
        <p className="muted small center">
          You are playing <strong>{myColor === 'p1' ? 'red' : 'yellow'}</strong>.
        </p>
      )}
    </main>
  );
}