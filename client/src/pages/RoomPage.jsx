import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { getSocket } from '../socket';
import { useAuth } from '../AuthContext';
import { useRoom } from '../RoomContext';
import Avatar from '../components/Avatar';
import ConnectionBadge from '../components/ConnectionBadge';
import Modal from '../components/Modal';
import { boardFor } from '../games/registry';

const LUDO_COLOR_HEX = {
  red: '#dc2626',
  green: '#16a34a',
  yellow: '#eab308',
  blue: '#2563eb',
};

const colorHex = (c) => LUDO_COLOR_HEX[c] || '#888';
const colorName = (c) => c.charAt(0).toUpperCase() + c.slice(1);

function ludoColorInfo(room) {
  if (room.ludoColorInfo) return room.ludoColorInfo;
  const n = room.players.length;
  const two = !!room.settings?.twoColorMode;
  let available;
  if (n === 2 && two) available = ['red', 'green', 'yellow', 'blue'];
  else if (n <= 2) available = ['red', 'yellow'];
  else if (n === 3) available = ['red', 'green', 'yellow'];
  else available = ['red', 'green', 'yellow', 'blue'];
  const required = n === 2 && two ? 2 : 1;
  return { available, required };
}

function isValidSpotifyUrl(raw) {
  try {
    const u = new URL(String(raw));
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const h = u.hostname.toLowerCase();
    return (
      h === 'open.spotify.com' ||
      h === 'spotify.link' ||
      h === 'www.spotify.link'
    );
  } catch {
    return false;
  }
}

export default function RoomPage() {
  const { code } = useParams();
  const upper = code.toUpperCase();
  const { user } = useAuth();
  const { room, connection, setRoom, chat, setChat } = useRoom();
  const navigate = useNavigate();
  const socket = getSocket();
  const [error, setError] = useState('');
  const [showExit, setShowExit] = useState(false);
  const [conflict, setConflict] = useState(null);
  const [resultDismissed, setResultDismissed] = useState(false);

  const isFourInARow = room?.gameId === 'four-in-a-row';
  const isLudo = room?.gameId === 'ludo';
  const boardOnOver = isFourInARow || isLudo;

  useEffect(() => {
    setResultDismissed(false);
  }, [room?.result?.endedAt, room?.status]);

  useEffect(() => {
    const onConflict = (payload) => setConflict(payload);
    const onReplaced = () => {
      setError('This match is now active on another device.');
      setRoom(null);
    };
    socket.on('session:conflict', onConflict);
    socket.on('session:replaced', onReplaced);
    return () => {
      socket.off('session:conflict', onConflict);
      socket.off('session:replaced', onReplaced);
    };
  }, [socket, setRoom]);

  useEffect(() => {
    if (room?.code === upper) return;
    if (conflict) return;
    socket.emit('room:join', { code: upper }, (res) => {
      if (res?.error) setError(res.error);
    });
  }, [upper, room?.code, socket, conflict]);

  function leave() {
    socket.emit('room:leave');
    setRoom(null);
    setChat([]);
    navigate('/app');
  }

  function takeover() {
    if (!conflict) return;
    socket.emit('session:takeover', { code: conflict.code });
    setConflict(null);
    socket.emit('room:join', { code: conflict.code }, (res) => {
      if (res?.error) setError(res.error);
    });
  }

  if (conflict) {
    return (
      <div className="center-screen">
        <div className="card stack gap-12" style={{ maxWidth: 420 }}>
          <h2>Already playing on another device</h2>
          <p className="muted">
            You’re signed in as <strong>{conflict.username}</strong> and already
            have this match open elsewhere.
          </p>
          <div className="row gap-12 end">
            <button className="btn btn-ghost" onClick={() => navigate('/app')}>
              Back to Hub
            </button>
            <button className="btn btn-primary" onClick={takeover}>
              Take over here
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="center-screen stack gap-12">
        <p className="error">{error}</p>
        <button className="btn" onClick={() => navigate('/app')}>
          Back to Hub
        </button>
      </div>
    );
  }

  if (!room || room.code !== upper) {
    return (
      <div className="center-screen stack gap-12">
        <span className="spinner" />
        <p className="muted">Loading room…</p>
      </div>
    );
  }

  const Board = boardFor(room.gameId);
  const showResultOverlay =
    room.status === 'over' && boardOnOver && !resultDismissed;

  return (
    <div className="page room-page">
      <header className="topbar">
        <div className="brand">
          ◆ {room.gameName} · {room.code}
        </div>
        <div className="row gap-12">
          {room.status !== 'lobby' && <JamPill room={room} />}
          <ConnectionBadge status={connection} />
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => setShowExit(true)}
          >
            Leave
          </button>
        </div>
      </header>

      {room.status === 'lobby' && <Lobby room={room} chat={chat} />}

      {room.status === 'over' && boardOnOver && resultDismissed && (
        <ResultBar
          room={room}
          onRematch={() => socket.emit('room:rematch')}
          onLeave={leave}
        />
      )}

      {(room.status === 'playing' ||
        (room.status === 'over' && boardOnOver)) &&
        Board && <Board room={room} />}

      {room.status === 'playing' && !Board && (
        <div className="center-screen muted">
          Game board not registered for “{room.gameId}”.
        </div>
      )}

      {room.status === 'over' && !boardOnOver && (
        <Summary room={room} onLeave={leave} />
      )}

      {room.status !== 'lobby' && <GameChat chat={chat} />}

      {showResultOverlay && (
        <ResultModal
          room={room}
          onViewBoard={() => setResultDismissed(true)}
          onRematch={() => socket.emit('room:rematch')}
          onLeave={leave}
        />
      )}

      {showExit && (
        <Modal title="Leave this room?" onClose={() => setShowExit(false)}>
          <p className="muted">
            {room.status === 'playing'
              ? 'Leaving mid-game counts as a forfeit.'
              : 'You can rejoin with the room code later.'}
          </p>
          <div className="row gap-12 end">
            <button
              className="btn btn-ghost"
              onClick={() => setShowExit(false)}
            >
              Stay
            </button>
            <button className="btn btn-danger" onClick={leave}>
              Leave room
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/* ---------------- Spotify Jam ---------------- */

function JamPill({ room }) {
  const { user } = useAuth();
  const socket = getSocket();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const jam = room.spotifyJam || null;
  const canManage =
    !!jam && (jam.sharedBy === user.id || room.hostId === user.id);

  function submit(e) {
    e?.preventDefault?.();
    setError('');
    const clean = input.trim();
    if (!isValidSpotifyUrl(clean)) {
      setError('Use an open.spotify.com or spotify.link URL.');
      return;
    }
    socket.emit('room:jam:set', { url: clean }, (res) => {
      if (res?.error) {
        setError(res.error);
        return;
      }
      setInput('');
    });
  }

  function clear() {
    setError('');
    socket.emit('room:jam:clear', {}, (res) => {
      if (res?.error) setError(res.error);
    });
  }

  async function copy() {
    if (!jam?.url) return;
    try {
      await navigator.clipboard.writeText(jam.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {}
  }

  return (
    <div className="jam-pill-wrap">
      <button
        type="button"
        className={`btn btn-ghost btn-sm jam-pill ${jam ? 'has-jam' : ''}`}
        onClick={() => setOpen((o) => !o)}
        title={jam ? 'Spotify Jam' : 'Share a Spotify Jam link'}
      >
        🎵 {jam ? 'Jam' : 'Share Jam'}
      </button>

      {open && (
        <div className="jam-popover card stack gap-8">
          <div className="row space-between">
            <strong className="small">Spotify Jam</strong>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setOpen(false)}
            >
              ✕
            </button>
          </div>

          {!jam && (
            <>
              <p className="muted small">
                In Spotify: <strong>Connect device → Start a Jam → Invite → Share link</strong>.
              </p>
              <form onSubmit={submit} className="stack gap-6">
                <input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Paste Spotify Jam link…"
                  autoComplete="off"
                />
                {error && <p className="error small">{error}</p>}
                <button className="btn btn-primary btn-sm" type="submit">
                  Share to room
                </button>
              </form>
            </>
          )}

          {jam && (
            <>
              <p className="muted small">
                Shared by <strong>{jam.sharedByName}</strong>
              </p>
              <div className="row gap-8 wrap-row">
                <a
                  className="btn btn-primary btn-sm"
                  href={jam.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Join Spotify Jam
                </a>
                <button
                  className="btn btn-sm"
                  type="button"
                  onClick={copy}
                >
                  {copied ? 'Copied ✓' : 'Copy link'}
                </button>
              </div>

              {canManage && (
                <>
                  <form onSubmit={submit} className="stack gap-6">
                    <input
                      value={input}
                      onChange={(e) => setInput(e.target.value)}
                      placeholder="Replace with a new link…"
                      autoComplete="off"
                    />
                    {error && <p className="error small">{error}</p>}
                    <div className="row gap-8 wrap-row">
                      <button className="btn btn-sm" type="submit">
                        Replace
                      </button>
                      <button
                        className="btn btn-sm btn-danger"
                        type="button"
                        onClick={clear}
                      >
                        Remove
                      </button>
                    </div>
                  </form>
                </>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function JamPanel({ room }) {
  const { user } = useAuth();
  const socket = getSocket();
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const jam = room.spotifyJam || null;
  const canManage =
    !!jam && (jam.sharedBy === user.id || room.hostId === user.id);

  function submit(e) {
    e.preventDefault();
    setError('');
    const clean = input.trim();
    if (!isValidSpotifyUrl(clean)) {
      setError('Use an open.spotify.com or spotify.link URL.');
      return;
    }
    socket.emit('room:jam:set', { url: clean }, (res) => {
      if (res?.error) {
        setError(res.error);
        return;
      }
      setInput('');
    });
  }

  function clear() {
    setError('');
    socket.emit('room:jam:clear', {}, (res) => {
      if (res?.error) setError(res.error);
    });
  }

  async function copy() {
    if (!jam?.url) return;
    try {
      await navigator.clipboard.writeText(jam.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {}
  }

  return (
    <section className="card stack gap-12 jam-panel">
      <div className="row space-between wrap-row gap-8">
        <h3>🎵 Spotify Jam</h3>
        {jam && (
          <span className="muted small">
            Shared by <strong>{jam.sharedByName}</strong>
          </span>
        )}
      </div>

      {!jam && (
        <>
          <p className="muted small">
            Share a Jam so everyone plays the same music. In Spotify:{' '}
            <strong>Connect device → Start a Jam → Invite → Share link</strong>,
            then paste the link here.
          </p>
          <form onSubmit={submit} className="row gap-8 wrap-row">
            <input
              className="grow"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Paste Spotify Jam link (open.spotify.com or spotify.link)"
              autoComplete="off"
            />
            <button className="btn btn-primary" type="submit">
              Share to room
            </button>
          </form>
          {error && <p className="error small">{error}</p>}
        </>
      )}

      {jam && (
        <>
          <p className="muted small">
            Everyone in the room can listen together while you play.
          </p>
          <div className="row gap-8 wrap-row">
            <a
              className="btn btn-primary"
              href={jam.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              Join Spotify Jam
            </a>
            <button className="btn" type="button" onClick={copy}>
              {copied ? 'Copied ✓' : 'Copy link'}
            </button>
          </div>

          {canManage && (
            <form onSubmit={submit} className="stack gap-8">
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Replace with a new link…"
                autoComplete="off"
              />
              {error && <p className="error small">{error}</p>}
              <div className="row gap-8 wrap-row">
                <button className="btn btn-sm" type="submit">
                  Replace
                </button>
                <button
                  className="btn btn-sm btn-danger"
                  type="button"
                  onClick={clear}
                >
                  Remove
                </button>
              </div>
            </form>
          )}
        </>
      )}
    </section>
  );
}

/* ---------------- Game Chat ---------------- */

function GameChat({ chat }) {
  const socket = getSocket();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');

  function send(e) {
    e.preventDefault();
    const clean = text.trim();
    if (!clean) return;
    socket.emit('lobby:chat', { text: clean });
    setText('');
  }

  return (
    <div className={`game-chat ${open ? 'open' : ''}`}>
      <button className="game-chat-toggle" onClick={() => setOpen((o) => !o)}>
        💬 Chat {open ? '▾' : '▸'}
      </button>
      {open && (
        <div className="game-chat-panel">
          <div className="game-chat-list">
            {chat.length === 0 && (
              <p className="muted small">No messages yet.</p>
            )}
            {chat.map((m, i) => (
              <div key={i} className="chat-msg">
                <strong>{m.username}</strong>
                <span>{m.text}</span>
              </div>
            ))}
          </div>
          <form onSubmit={send} className="game-chat-form row gap-6">
            <input
              className="grow"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Message…"
              maxLength={200}
            />
            <button className="btn btn-sm" type="submit">
              Send
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

/* ---------------- Post-game overlay ---------------- */

function ResultModal({ room, onViewBoard, onRematch, onLeave }) {
  const { user } = useAuth();
  const result = room.result || {};
  const isHost = room.hostId === user.id;
  const didWin =
    result.winnerId === user.id || (result.winnerIds || []).includes(user.id);
  const isDraw = !!result.draw;
  const winnerName = result.winnerName || null;

  const headline = isDraw
    ? 'Draw!'
    : didWin
    ? 'You win! 🎉'
    : `${winnerName || 'Opponent'} wins`;
  const sub = isDraw
    ? 'Well played, everyone.'
    : didWin
    ? 'Nice work.'
    : 'Better luck next round.';

  const isLudo = room.gameId === 'ludo';
  const gamePlayers = room.game?.players || [];
  const gamePlayerColors = room.game?.playerColors || [];
  const colorsByUser = {};
  gamePlayers.forEach((uid, i) => {
    colorsByUser[uid] = gamePlayerColors[i] || [];
  });

  return (
    <Modal title="Match complete" onClose={onViewBoard}>
      <div className="stack gap-12 center">
        <p className="eyebrow">
          {isDraw ? 'Match drawn' : didWin ? 'Victory' : 'Defeat'}
        </p>
        <h2>{headline}</h2>
        <p className="muted">{sub}</p>

        {isLudo && (
          <div className="result-players row gap-20 center wrap-row">
            {room.players.map((p) => {
              const colors = colorsByUser[p.userId] || [];
              const isWinner =
                result.winnerId === p.userId ||
                (result.winnerIds || []).includes(p.userId);
              return (
                <div key={p.userId} className="stack center gap-6">
                  <Avatar
                    seed={p.avatarSeed}
                    name={p.username}
                    size={44}
                    avatarUrl={p.avatarUrl}
                  />
                  <strong>{p.username}</strong>
                  {colors.length > 0 && (
                    <span className="row gap-6">
                      {colors.map((c) => (
                        <span
                          key={c}
                          className="ludo-color-dot"
                          style={{ background: colorHex(c) }}
                          title={colorName(c)}
                        />
                      ))}
                    </span>
                  )}
                  <span className="muted small">
                    {isDraw ? 'Draw' : isWinner ? 'Winner' : 'Runner-up'}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        <div className="row gap-12 center wrap-row">
          <button className="btn btn-primary" onClick={onViewBoard}>
            View board
          </button>
          {isHost ? (
            <button className="btn" onClick={onRematch}>
              Rematch
            </button>
          ) : (
            <span className="muted small">Waiting for host to rematch…</span>
          )}
          <button className="btn btn-ghost" onClick={onLeave}>
            Exit to Hub
          </button>
        </div>
      </div>
    </Modal>
  );
}

function ResultBar({ room, onRematch, onLeave }) {
  const { user } = useAuth();
  const result = room.result || {};
  const isHost = room.hostId === user.id;
  const didWin =
    result.winnerId === user.id || (result.winnerIds || []).includes(user.id);
  const isDraw = !!result.draw;
  const winnerName = result.winnerName || null;

  const text = isDraw
    ? 'Draw'
    : didWin
    ? 'You won'
    : `${winnerName || 'Opponent'} won`;

  return (
    <div className="result-bar-wrap">
      <div className="result-bar">
        <span className="result-bar-text">{text}</span>
        <div className="row gap-8">
          {isHost && (
            <button className="btn btn-sm" onClick={onRematch}>
              Rematch
            </button>
          )}
          <button className="btn btn-sm btn-ghost" onClick={onLeave}>
            Exit to Hub
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Lobby ---------------- */

function Lobby({ room, chat }) {
  const { user } = useAuth();
  const socket = getSocket();
  const [text, setText] = useState('');
  const [copied, setCopied] = useState(false);
  const [settingsError, setSettingsError] = useState('');

  const me = room.players.find((p) => p.userId === user.id);
  const isHost = room.hostId === user.id;
  const isLudo = room.gameId === 'ludo';
  const twoColorMode = !!room.settings?.twoColorMode;
  const slots = isLudo && twoColorMode ? 2 : room.maxPlayers;

  const canStart =
    isHost &&
    room.players.length >= room.minPlayers &&
    room.players.every((p) => p.ready) &&
    !(isLudo && twoColorMode && room.players.length !== 2);

  const inviteUrl = `${window.location.origin}/join/${room.code}`;
  const colorInfo = isLudo ? ludoColorInfo(room) : null;
  const myClaims = room.colorClaims?.[user.id] || [];

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {}
  }

  function toggleReady() {
    socket.emit('room:ready', { ready: !me?.ready });
  }

  function start() {
    setSettingsError('');
    socket.emit('room:start', {}, (res) => {
      if (res?.error) setSettingsError(res.error);
    });
  }

  function updateSetting(key, value) {
    setSettingsError('');
    socket.emit('room:settings', { settings: { [key]: value } }, (res) => {
      if (res?.error) setSettingsError(res.error);
    });
  }

  function sendChat(e) {
    e.preventDefault();
    const clean = text.trim();
    if (!clean) return;
    socket.emit('lobby:chat', { text: clean });
    setText('');
  }

  function claimColor(color) {
    setSettingsError('');
    socket.emit('room:color-claim', { color }, (res) => {
      if (res?.error) setSettingsError(res.error);
    });
  }

  return (
    <main className="wrap stack gap-20 lobby">
      <section className="card stack gap-12">
        <div className="row space-between">
          <div>
            <h2>{room.gameName} · Waiting room</h2>
            <p className="muted small">
              {room.players.length}/{room.maxPlayers} players · needs at least{' '}
              {room.minPlayers} ·{' '}
              {room.mode === 'quick' ? 'Quick match' : 'Private room'}
            </p>
          </div>
          <div className="stack gap-6 end">
            <span className="muted small">Room code</span>
            <span className="room-code">{room.code}</span>
          </div>
        </div>

        <div className="invite-row">
          <input
            readOnly
            value={inviteUrl}
            className="grow"
            onFocus={(e) => e.target.select()}
          />
          <button className="btn" onClick={copyInvite}>
            {copied ? 'Copied ✓' : 'Copy invite link'}
          </button>
        </div>

        <div className="player-slots">
          {Array.from({ length: slots }, (_, i) => {
            const p = room.players[i];
            if (!p) {
              return (
                <div key={i} className="slot empty">
                  <span className="muted">Waiting for player {i + 1}…</span>
                </div>
              );
            }
            const claims = room.colorClaims?.[p.userId] || [];
            return (
              <div
                key={p.userId}
                className={`slot ${p.connected ? '' : 'disconnected'}`}
              >
                <Avatar
                  seed={p.avatarSeed}
                  name={p.username}
                  size={44}
                  avatarUrl={p.avatarUrl}
                />
                <div className="grow">
                  <div className="row gap-8">
                    <strong>{p.username}</strong>
                    {p.isHost && (
                      <span className="badge badge-host">Host</span>
                    )}
                    {p.userId === user.id && <span className="badge">You</span>}
                    {claims.length > 0 && (
                      <span className="row gap-6">
                        {claims.map((c) => (
                          <span
                            key={c}
                            className="ludo-color-dot"
                            style={{ background: colorHex(c) }}
                            title={colorName(c)}
                          />
                        ))}
                      </span>
                    )}
                  </div>
                  <span className="muted small">
                    {!p.connected
                      ? 'Reconnecting…'
                      : p.ready
                      ? 'Ready'
                      : 'Not ready'}
                  </span>
                </div>
                <span
                  className={`status-dot ${
                    p.connected ? (p.ready ? 'ready' : 'idle') : 'offline'
                  }`}
                />
              </div>
            );
          })}
        </div>

        {isLudo && (
          <div className="ludo-settings stack gap-8">
            <h3>Ludo rules</h3>

            <label className="toggle-row">
              <input
                type="checkbox"
                checked={twoColorMode}
                disabled={!isHost || room.players.length !== 2}
                onChange={(e) =>
                  updateSetting('twoColorMode', e.target.checked)
                }
              />
              <span>2 colors each (2 players only)</span>
            </label>

            {room.players.length !== 2 && (
              <p className="muted small">
                2-color mode becomes available when exactly 2 players are in the
                room.
              </p>
            )}

            {colorInfo && (
              <div className="ludo-color-claims stack gap-8">
                <h3>Player colors</h3>
                <p className="muted small">
                  Claim your color{colorInfo.required > 1 ? 's' : ''}. Unclaimed
                  colors are auto-assigned when the game starts.
                </p>
                <div className="color-claim-grid">
                  {colorInfo.available.map((color) => {
                    const claimer = room.players.find((p) =>
                      (room.colorClaims?.[p.userId] || []).includes(color)
                    );
                    const claimedByMe = myClaims.includes(color);
                    const claimedByOther =
                      claimer && claimer.userId !== user.id;
                    const atLimit =
                      myClaims.length >= colorInfo.required && !claimedByMe;
                    return (
                      <button
                        key={color}
                        type="button"
                        className={`color-claim-btn ${
                          claimedByMe ? 'claimed-me' : ''
                        } ${claimedByOther ? 'claimed-other' : ''} ${
                          !claimer ? 'unclaimed' : ''
                        }`}
                        disabled={claimedByOther || (atLimit && !claimedByMe)}
                        onClick={() => claimColor(color)}
                        title={
                          claimer
                            ? `Claimed by ${claimer.username}`
                            : 'Unclaimed'
                        }
                      >
                        <span
                          className="color-swatch"
                          style={{ background: colorHex(color) }}
                        />
                        <span>{colorName(color)}</span>
                        {claimer && (
                          <span className="color-claimer">
                            {claimer.username}
                          </span>
                        )}
                        {claimedByMe && <span className="color-check">✓</span>}
                      </button>
                    );
                  })}
                </div>
                {myClaims.length < colorInfo.required && (
                  <p className="muted small">
                    You need {colorInfo.required - myClaims.length} more
                    color(s).
                  </p>
                )}
              </div>
            )}

            {settingsError && <p className="error">{settingsError}</p>}
          </div>
        )}

        <div className="row gap-12 end wrap-row">
          <button
            className={`btn ${me?.ready ? '' : 'btn-primary'}`}
            onClick={toggleReady}
          >
            {me?.ready ? 'Not ready' : 'Ready up'}
          </button>
          {isHost && (
            <button
              className="btn btn-primary"
              disabled={!canStart}
              onClick={start}
            >
              Start game
            </button>
          )}
        </div>

        {isHost && !canStart && (
          <p className="muted small">
            {room.players.length < room.minPlayers
              ? `Need ${room.minPlayers - room.players.length} more player(s). Share the invite link.`
              : 'Waiting for all players to be ready.'}
          </p>
        )}
      </section>

      <JamPanel room={room} />

      <section className="card stack gap-12">
        <h3>Lobby chat</h3>
        <div className="chat-list">
          {chat.length === 0 && (
            <p className="muted small">Say hi while you wait.</p>
          )}
          {chat.map((m, i) => (
            <div key={i} className="chat-msg">
              <strong>{m.username}</strong>
              <span>{m.text}</span>
            </div>
          ))}
        </div>
        <form onSubmit={sendChat} className="row gap-8">
          <input
            className="grow"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Type a message…"
            maxLength={200}
          />
          <button className="btn" type="submit">
            Send
          </button>
        </form>
      </section>
    </main>
  );
}

/* ---------------- Summary (Word Grid etc.) ---------------- */

function Summary({ room, onLeave }) {
  const { user } = useAuth();
  const socket = getSocket();
  const result = room.result || {};

  const isHost = room.hostId === user.id;
  const didWin =
    result.winnerId === user.id || (result.winnerIds || []).includes(user.id);
  const isDraw = !!result.draw;

  const headline = isDraw ? 'Draw!' : didWin ? 'You win! 🎉' : 'You lost';
  const sub = isDraw
    ? 'Well played, everyone.'
    : didWin
    ? 'Nice work.'
    : 'Better luck next round.';

  function rematch() {
    socket.emit('room:rematch');
  }

  return (
    <main className="wrap stack gap-20 summary">
      <div className="card stack gap-12 center">
        <p className="eyebrow">
          {isDraw ? 'Match drawn' : didWin ? 'Victory' : 'Defeat'}
        </p>
        <h1>{headline}</h1>
        <p className="muted">{sub}</p>

        <div className="result-players row gap-20 center wrap-row">
          {room.players.map((p) => (
            <div key={p.userId} className="stack center gap-6">
              <Avatar
                seed={p.avatarSeed}
                name={p.username}
                size={52}
                avatarUrl={p.avatarUrl}
              />
              <strong>{p.username}</strong>
              <span className="muted small">
                {isDraw
                  ? 'Draw'
                  : result.winnerId === p.userId ||
                    (result.winnerIds || []).includes(p.userId)
                  ? 'Winner'
                  : 'Runner-up'}
              </span>
            </div>
          ))}
        </div>

        <div className="row gap-12 center wrap-row">
          {isHost ? (
            <button className="btn btn-primary" onClick={rematch}>
              Play again
            </button>
          ) : (
            <span className="muted small">
              Waiting for host to start a rematch…
            </span>
          )}
          <button className="btn" onClick={onLeave}>
            Return to Hub
          </button>
        </div>
      </div>
    </main>
  );
}