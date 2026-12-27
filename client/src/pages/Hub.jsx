import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { getSocket } from '../socket';
import { useAuth } from '../AuthContext';
import { useRoom } from '../RoomContext';
import Avatar from '../components/Avatar';
import ConnectionBadge from '../components/ConnectionBadge';
import Modal from '../components/Modal';
import ThemeToggle from '../components/ThemeToggle';

export default function Hub() {
  const { user, stats, refresh } = useAuth();
  const { room, connection, setRoom } = useRoom();
  const socket = getSocket();
  const navigate = useNavigate();

  const [games, setGames] = useState([]);
  const [gamesLoading, setGamesLoading] = useState(true);
  const [gamesError, setGamesError] = useState('');

  const [searchingGame, setSearchingGame] = useState(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [matches, setMatches] = useState([]);
  const [showUpgrade, setShowUpgrade] = useState(false);

  useEffect(() => {
    let cancelled = false;

    setGamesLoading(true);
    setGamesError('');

    api('/games')
      .then((d) => {
        if (cancelled) return;
        setGames(d.games || []);
      })
      .catch((err) => {
        if (cancelled) return;
        setGamesError(err.message || 'Could not load games.');
      })
      .finally(() => {
        if (!cancelled) setGamesLoading(false);
      });

    api('/me/matches')
      .then((d) => {
        if (cancelled) return;
        setMatches(d.matches || []);
      })
      .catch(() => {});

    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (room) navigate(`/room/${room.code}`);
  }, [room, navigate]);

  useEffect(() => {
    const onMatched = ({ code: roomCode }) => {
      setSearchingGame(null);
      navigate(`/room/${roomCode}`);
    };
    const onStatus = ({ searching }) => {
      if (!searching) setSearchingGame(null);
    };
    const onNotice = (n) => {
      if (n?.type === 'error') {
        setError(n.message);
        setSearchingGame(null);
      }
    };

    socket.on('matchmaking:matched', onMatched);
    socket.on('matchmaking:status', onStatus);
    socket.on('notice', onNotice);

    return () => {
      socket.off('matchmaking:matched', onMatched);
      socket.off('matchmaking:status', onStatus);
      socket.off('notice', onNotice);
    };
  }, [socket, navigate]);

  function quickMatch(gameId) {
    setError('');
    setSearchingGame(gameId);
    socket.emit('matchmaking:find', { gameId });
  }

  function cancelSearch() {
    if (!searchingGame) return;
    socket.emit('matchmaking:cancel', { gameId: searchingGame });
    setSearchingGame(null);
  }

  function createRoom(gameId) {
    setError('');
    if (user.isGuest) {
      setShowUpgrade(true);
      return;
    }
    socket.emit('room:create', { gameId }, (res) => {
      if (res?.error) {
        if (res.code === 'REGISTERED_ONLY') {
          setShowUpgrade(true);
          return;
        }
        setError(res.error);
        return;
      }
      navigate(`/room/${res.code}`);
    });
  }

  function joinByCode(e) {
    e.preventDefault();
    setError('');
    const clean = code.trim().toUpperCase();
    if (clean.length !== 6) return setError('Enter a 6-character room code.');

    socket.emit('room:join', { code: clean }, (res) => {
      if (res?.error) return setError(res.error);
      if (res?.conflict) return;
      navigate(`/room/${res.code}`);
    });
  }

  async function logout() {
    await api('/auth/logout', { method: 'POST' });
    socket.disconnect();
    setRoom(null);
    await refresh();
    navigate('/');
  }

  const winRate = stats?.games ? Math.round((stats.wins / stats.games) * 100) : 0;

  return (
    <div className="page">
      <header className="topbar">
        <div className="brand">◆ Orbit Arena</div>
        <div className="row gap-12">
          <ThemeToggle />
          <ConnectionBadge status={connection} />
          <Link to="/app/settings" className="btn btn-ghost btn-sm">
            ⚙ Settings
          </Link>
          <div className="row gap-8">
            <Avatar
              seed={user.avatarSeed}
              name={user.username}
              size={34}
              avatarUrl={user.avatarUrl}
            />
            <span className="hide-sm">{user.username}</span>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={logout}>
            Log out
          </button>
        </div>
      </header>

      <main className="wrap stack gap-20 hub">
        {user.isGuest && (
          <div className="banner warn row space-between wrap-row gap-12">
            <span>
              Guests can join rooms with an invite code. Sign in to create a private room.
            </span>
            <button className="btn btn-sm" onClick={() => setShowUpgrade(true)}>
              Create account
            </button>
          </div>
        )}

        <section className="stack gap-6">
          <h1>Game Library</h1>
          <p className="muted">Pick a game, jump in with Quick Match, or start a private room.</p>
        </section>

        {gamesLoading && (
          <p className="muted">
            <span className="spinner" style={{ marginRight: 8 }} />
            Loading games…
          </p>
        )}

        {gamesError && (
          <div className="banner warn row space-between wrap-row gap-12">
            <span>Could not load the game library: {gamesError}</span>
            <button className="btn btn-sm" onClick={() => window.location.reload()}>
              Retry
            </button>
          </div>
        )}

        {!gamesLoading && !gamesError && games.length === 0 && (
          <div className="banner warn">
            No games are registered on the server yet.
          </div>
        )}

        {games.length > 0 && (
          <section className="game-grid">
            {games.map((g) => (
              <div key={g.id} className="card game-card" style={{ borderColor: g.accent }}>
                <div
                  className="game-card-head"
                  style={{ background: `linear-gradient(135deg, ${g.accent}22, transparent)` }}
                >
                  <h3>{g.name}</h3>
                  <p className="muted small">{g.description}</p>
                </div>

                <div className="game-card-meta row gap-8 wrap-row">
                  {g.tags.map((t) => (
                    <span key={t} className="badge">{t}</span>
                  ))}
                  <span className="badge">~{g.estimatedMinutes} min</span>
                </div>

                <div className="row gap-8 wrap-row">
                  {searchingGame === g.id ? (
                    <>
                      <span className="searching grow">
                        <span className="spinner" /> Searching…
                      </span>
                      <button className="btn btn-ghost btn-sm" onClick={cancelSearch}>
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        className="btn btn-primary grow"
                        onClick={() => quickMatch(g.id)}
                        disabled={!!searchingGame}
                      >
                        Quick Match
                      </button>

                      {user.isGuest ? (
                        <button
                          className="btn"
                          onClick={() => setShowUpgrade(true)}
                          disabled={!!searchingGame}
                          title="Create an account to host a private room"
                        >
                          Sign in to create
                        </button>
                      ) : (
                        <button
                          className="btn"
                          onClick={() => createRoom(g.id)}
                          disabled={!!searchingGame}
                        >
                          Create Room
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            ))}
          </section>
        )}

        <section className="card stack gap-12">
          <h3>Join with room code</h3>
          <form onSubmit={joinByCode} className="row gap-8 wrap-row">
            <input
              className="code-input grow"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 6))}
              placeholder="ABC123"
              inputMode="text"
              autoCapitalize="characters"
              maxLength={6}
              aria-label="Room code"
            />
            <button className="btn" type="submit">Join room</button>
          </form>
          {error && <p className="error">{error}</p>}
        </section>

        <section className="grid-2">
          <div className="card">
            <h3>Your stats</h3>
            <div className="stat-grid">
              <div><span className="stat-num">{stats?.games ?? 0}</span><span className="muted small">Games</span></div>
              <div><span className="stat-num">{stats?.wins ?? 0}</span><span className="muted small">Wins</span></div>
              <div><span className="stat-num">{stats?.losses ?? 0}</span><span className="muted small">Losses</span></div>
              <div><span className="stat-num">{stats?.draws ?? 0}</span><span className="muted small">Draws</span></div>
              <div><span className="stat-num">{winRate}%</span><span className="muted small">Win rate</span></div>
              <div><span className="stat-num">{stats?.xp ?? 0}</span><span className="muted small">XP</span></div>
            </div>
          </div>

          <div className="card">
            <h3>Recent matches</h3>
            {matches.length === 0 ? (
              <p className="muted">No matches yet — play your first game.</p>
            ) : (
              <ul className="match-list">
                {matches.map((m) => (
                  <li key={m.id} className="row space-between">
                    <span className={`badge badge-${m.outcome}`}>
                      {m.outcome === 'win' ? 'Win' : m.outcome === 'loss' ? 'Loss' : 'Draw'}
                    </span>
                    <span className="muted small">
                      {m.game} · {new Date(m.ended_at).toLocaleString()}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </main>

      {showUpgrade && (
        <UpgradeModal
          onClose={() => setShowUpgrade(false)}
          onDone={() => { setShowUpgrade(false); refresh(); }}
        />
      )}
    </div>
  );
}

function UpgradeModal({ onClose, onDone }) {
  const [form, setForm] = useState({ email: '', password: '', username: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const googleHref = `/api/auth/google?link=1&redirect=${encodeURIComponent('/app')}`;

  async function submit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await api('/auth/upgrade', { method: 'POST', body: form });
      onDone();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Create your account" onClose={onClose}>
      <div className="stack gap-12">
        <p className="muted small">
          Keep your stats, XP, and room seat. You’ll use this account on every device.
        </p>

        <a className="btn" href={googleHref}>
          Continue with Google
        </a>

        <div className="divider"><span>or use email</span></div>

        <form onSubmit={submit} className="stack gap-12">
          <label className="field">
            <span>Username</span>
            <input
              value={form.username}
              onChange={(e) => setForm({ ...form, username: e.target.value })}
              placeholder="player_one"
              autoComplete="username"
              required
            />
          </label>

          <label className="field">
            <span>Email</span>
            <input
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="you@example.com"
              autoComplete="email"
              required
            />
          </label>

          <label className="field">
            <span>Password</span>
            <input
              type="password"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              placeholder="At least 8 characters"
              autoComplete="new-password"
              required
            />
          </label>

          {error && <p className="error">{error}</p>}

          <button className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save progress'}
          </button>
        </form>
      </div>
    </Modal>
  );
}