import { Server } from 'socket.io';
import cookie from 'cookie';
import crypto from 'node:crypto';
import { userFromToken, q } from './auth.js';
import { getGame } from './games/registry.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const rooms = new Map();
const queues = new Map();

function makeCode() {
  let code;
  do {
    code = Array.from(
      { length: 6 },
      () => CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)]
    ).join('');
  } while (rooms.has(code));
  return code;
}

function roomOf(userId) {
  for (const room of rooms.values()) {
    if (room.players.some((p) => p.userId === userId)) return room;
  }
  return null;
}

function ludoAvailableColors(room) {
  if (room.gameId !== 'ludo') return [];
  const n = room.players.length;
  if (n === 2 && room.settings?.twoColorMode) {
    return ['red', 'green', 'yellow', 'blue'];
  }
  if (n <= 2) return ['red', 'yellow'];
  if (n === 3) return ['red', 'green', 'yellow'];
  return ['red', 'green', 'yellow', 'blue'];
}

function ludoRequiredColors(room) {
  if (room.gameId !== 'ludo') return 0;
  if (room.players.length === 2 && room.settings?.twoColorMode) return 2;
  return 1;
}

function normalizeLudoClaims(room) {
  if (room.gameId !== 'ludo') {
    room.colorClaims = {};
    return;
  }
  if (!room.colorClaims) room.colorClaims = {};
  const available = new Set(ludoAvailableColors(room));
  const required = ludoRequiredColors(room);
  const used = new Set();
  const next = {};
  for (const p of room.players) {
    const claims = (room.colorClaims[p.userId] || [])
      .filter((c) => available.has(c) && !used.has(c))
      .slice(0, required);
    claims.forEach((c) => used.add(c));
    next[p.userId] = claims;
  }
  room.colorClaims = next;
}

function normalizeLudoSettings(room) {
  if (room.gameId !== 'ludo') {
    room.colorClaims = {};
    return;
  }
  if (!room.settings) room.settings = {};
  if (room.settings.twoColorMode && room.players.length !== 2) {
    room.settings = { ...room.settings, twoColorMode: false };
  }
  normalizeLudoClaims(room);
}

function createRoom(host, gameId) {
  const game = getGame(gameId);
  if (!game) throw new Error('Unknown game.');

  const code = makeCode();
  const room = {
    code,
    gameId,
    mode: 'private',
    hostId: host.id,
    status: 'lobby',
    createdAt: Date.now(),
    emptySince: null,
    settings: { ...(game.DEFAULT_SETTINGS || {}) },
    colorClaims: {},
    spotifyJam: null,
    players: [
      {
        userId: host.id,
        username: host.username,
        avatarSeed: host.avatar_seed,
        avatarUrl: host.avatar_url || null,
        ready: false,
        connected: true,
        socketId: null,
      },
    ],
    game: null,
    result: null,
  };

  rooms.set(code, room);
  return room;
}

function serialize(room) {
  const game = getGame(room.gameId);
  return {
    code: room.code,
    gameId: room.gameId,
    gameName: game?.DISPLAY_NAME ?? room.gameId,
    mode: room.mode,
    hostId: room.hostId,
    status: room.status,
    minPlayers: game?.MIN_PLAYERS ?? 2,
    maxPlayers: game?.MAX_PLAYERS ?? 2,
    settings: room.settings || {},
    colorClaims: room.colorClaims || {},
    spotifyJam: room.spotifyJam || null,
    ludoColorInfo:
      room.gameId === 'ludo'
        ? {
            available: ludoAvailableColors(room),
            required: ludoRequiredColors(room),
          }
        : null,
    createdAt: room.createdAt,
    players: room.players.map((p) => ({
      userId: p.userId,
      username: p.username,
      avatarSeed: p.avatarSeed,
      avatarUrl: p.avatarUrl || null,
      ready: p.ready,
      connected: p.connected,
      isHost: p.userId === room.hostId,
    })),
    game: room.game ? game?.getGameState(room.game, null) : null,
    result: room.result,
  };
}

function serializeFor(room, viewerId) {
  const game = getGame(room.gameId);
  const base = serialize(room);
  if (room.game && game) {
    base.game = game.getGameState(room.game, viewerId);
  }
  return base;
}

function emitRoom(io, room) {
  for (const p of room.players) {
    const s = io.sockets.sockets.get(p.socketId);
    if (s) s.emit('room:state', serializeFor(room, p.userId));
  }
  io.to(`room:${room.code}`).emit('room:state-broadcast', serialize(room));
}

function startGame(io, room) {
  const game = getGame(room.gameId);
  if (!game) return;
  if (room.players.length < game.MIN_PLAYERS) return;
  if (
    room.gameId === 'ludo' &&
    room.settings?.twoColorMode &&
    room.players.length !== 2
  ) {
    return;
  }

  room.status = 'playing';
  room.result = null;

  const options = { ...(room.settings || {}) };

  if (room.gameId === 'ludo') {
    normalizeLudoClaims(room);
    const available = ludoAvailableColors(room);
    const required = ludoRequiredColors(room);
    const used = new Set();
    const playerColors = room.players.map((p) => {
      const claims = (room.colorClaims?.[p.userId] || [])
        .filter((c) => available.includes(c) && !used.has(c))
        .slice(0, required);
      claims.forEach((c) => used.add(c));
      return claims;
    });
    for (let i = 0; i < playerColors.length; i++) {
      while (playerColors[i].length < required) {
        const next = available.find((c) => !used.has(c));
        if (!next) break;
        used.add(next);
        playerColors[i].push(next);
      }
    }
    options.playerColors = playerColors;
  }

  room.game = game.createGame(
    room.players.map((p) => p.userId),
    options
  );
  emitRoom(io, room);
}

function finishGame(io, room) {
  const game = getGame(room.gameId);
  const g = room.game;
  const result = game.getResult(g);

  room.status = 'over';
  const winnerName =
    room.players.find((p) => p.userId === result.winnerId)?.username ?? null;
  room.result = {
    ...result,
    winnerName,
    endedAt: Date.now(),
  };

  const matchId = crypto.randomUUID();
  q.recordMatch.run(
    matchId,
    room.gameId,
    room.mode,
    result.winnerId ?? null,
    result.draw ? 'draw' : 'win',
    g.startedAt,
    Date.now()
  );

  for (const p of room.players) {
    let outcome = 'draw';
    if (!result.draw) {
      outcome = result.winnerId === p.userId ? 'win' : 'loss';
    }
    q.recordMatchPlayer.run(matchId, p.userId, outcome);
    q.bumpStats.run({
      user_id: p.userId,
      win: outcome === 'win' ? 1 : 0,
      loss: outcome === 'loss' ? 1 : 0,
      draw: outcome === 'draw' ? 1 : 0,
      xp: outcome === 'win' ? 100 : outcome === 'draw' ? 50 : 25,
    });
  }

  emitRoom(io, room);
}

function scheduleNoMovesAdvance(io, room, expectedState) {
  const delay = Math.max(0, (expectedState.autoAdvanceAt || 0) - Date.now());
  const roomCode = room.code;
  const gameId = room.gameId;
  setTimeout(() => {
    const r = rooms.get(roomCode);
    if (!r) return;
    if (r.status !== 'playing') return;
    if (r.game !== expectedState) return;
    if (r.game.phase !== 'no-moves') return;
    const game = getGame(gameId);
    if (!game) return;
    const actorId = r.game.players[r.game.turnIndex];
    const adv = game.applyMove(r.game, actorId, { type: 'advance' });
    if (!adv.ok) return;
    r.game = adv.state;
    if (game.isOver(r.game)) finishGame(io, r);
    else emitRoom(io, r);
  }, delay);
}

function leaveRoom(io, socket, userId) {
  const room = rooms.get(socket.data.roomCode);
  if (!room) return;

  const idx = room.players.findIndex((p) => p.userId === userId);
  if (idx === -1) return;

  room.players.splice(idx, 1);
  if (room.colorClaims) delete room.colorClaims[userId];
  socket.leave(`room:${room.code}`);
  socket.data.roomCode = null;

  if (room.players.length === 0) {
    rooms.delete(room.code);
    return;
  }

  if (room.hostId === userId) room.hostId = room.players[0].userId;

  normalizeLudoSettings(room);

  if (
    room.status === 'playing' &&
    room.game &&
    !getGame(room.gameId).isOver(room.game)
  ) {
    room.status = 'over';
    room.result = {
      winnerId: room.players[0].userId,
      draw: false,
      forfeit: true,
      players: room.players.map((p) => p.userId),
      endedAt: Date.now(),
    };

    const matchId = crypto.randomUUID();
    q.recordMatch.run(
      matchId,
      room.gameId,
      room.mode,
      room.players[0].userId,
      'forfeit',
      room.game.startedAt,
      Date.now()
    );

    for (const p of room.players) {
      const outcome = p.userId === room.players[0].userId ? 'win' : 'loss';
      q.recordMatchPlayer.run(matchId, p.userId, outcome);
      q.bumpStats.run({
        user_id: p.userId,
        win: outcome === 'win' ? 1 : 0,
        loss: outcome === 'loss' ? 1 : 0,
        draw: 0,
        xp: outcome === 'win' ? 100 : 0,
      });
    }
  }

  emitRoom(io, room);
}

function getQueue(gameId) {
  if (!queues.has(gameId)) queues.set(gameId, []);
  return queues.get(gameId);
}

function tryMatch(io, gameId) {
  const game = getGame(gameId);
  if (!game) return;
  const qEntries = getQueue(gameId);
  const needed = game.MIN_PLAYERS;

  while (qEntries.length >= needed) {
    const entrants = qEntries.splice(0, needed);
    const room = createRoom(
      {
        id: entrants[0].userId,
        username: entrants[0].username,
        avatar_seed: entrants[0].avatarSeed,
        avatar_url: entrants[0].avatarUrl || null,
      },
      gameId
    );
    room.mode = 'quick';
    room.players[0].ready = true;

    for (let i = 1; i < entrants.length; i++) {
      room.players.push({
        userId: entrants[i].userId,
        username: entrants[i].username,
        avatarSeed: entrants[i].avatarSeed,
        avatarUrl: entrants[i].avatarUrl || null,
        ready: true,
        connected: true,
        socketId: entrants[i].socketId,
      });
    }

    for (const entry of entrants) {
      const s = io.sockets.sockets.get(entry.socketId);
      if (!s) continue;
      s.join(`room:${room.code}`);
      s.data.roomCode = room.code;
      const p = room.players.find((pl) => pl.userId === entry.userId);
      if (p) p.socketId = entry.socketId;
      s.emit('matchmaking:matched', { code: room.code, gameId });
    }

    room.status = 'playing';
    normalizeLudoSettings(room);
    room.game = game.createGame(
      room.players.map((p) => p.userId),
      room.settings || {}
    );
    emitRoom(io, room);
  }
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

export function attachRealtime(httpServer) {
  const io = new Server(httpServer, {
    cors: { origin: true, credentials: true },
  });

  io.use((socket, next) => {
    const parsed = cookie.parse(socket.handshake.headers.cookie || '');
    const user = userFromToken(parsed.gp_session);
    if (!user) return next(new Error('unauthorized'));
    socket.data.user = user;
    next();
  });

  io.on('connection', (socket) => {
    const user = socket.data.user;

    const existing = roomOf(user.id);
    if (existing) {
      const p = existing.players.find((pl) => pl.userId === user.id);
      if (p) {
        if (p.socketId && p.socketId !== socket.id && p.connected) {
          socket.emit('session:conflict', {
            code: existing.code,
            username: user.username,
          });
        } else {
          p.socketId = socket.id;
          p.connected = true;
          existing.emptySince = null;
          socket.join(`room:${existing.code}`);
          socket.data.roomCode = existing.code;
          emitRoom(io, existing);
        }
      }
    }

    socket.on('session:takeover', ({ code } = {}) => {
      const room = rooms.get(String(code || '').toUpperCase());
      if (!room) return;
      const p = room.players.find((pl) => pl.userId === user.id);
      if (!p) return;

      if (p.socketId && p.socketId !== socket.id) {
        const old = io.sockets.sockets.get(p.socketId);
        if (old) {
          old.emit('session:replaced');
          old.leave(`room:${room.code}`);
          old.data.roomCode = null;
        }
      }

      p.socketId = socket.id;
      p.connected = true;
      socket.join(`room:${room.code}`);
      socket.data.roomCode = room.code;
      emitRoom(io, room);
    });

    socket.on('session:profile-updated', ({ username, avatarUrl } = {}) => {
      const uid = user.id;
      if (typeof username === 'string' && username.trim().length > 0) {
        socket.data.user.username = username.trim();
      }
      if (avatarUrl === null || typeof avatarUrl === 'string') {
        socket.data.user.avatar_url = avatarUrl;
      }
      for (const room of rooms.values()) {
        const p = room.players.find((pl) => pl.userId === uid);
        if (!p) continue;
        if (typeof username === 'string' && username.trim().length > 0) {
          p.username = username.trim();
        }
        if (avatarUrl === null || typeof avatarUrl === 'string') {
          p.avatarUrl = avatarUrl;
        }
        emitRoom(io, room);
      }
    });

    socket.on('room:create', ({ gameId } = {}, ack) => {
      if (user.is_guest) {
        return ack?.({
          error: 'Create an account to host a private room.',
          code: 'REGISTERED_ONLY',
        });
      }

      if (roomOf(user.id)) {
        return ack?.({ error: 'You are already in a room.' });
      }

      try {
        const room = createRoom(user, gameId);
        const p = room.players[0];
        p.socketId = socket.id;
        socket.join(`room:${room.code}`);
        socket.data.roomCode = room.code;
        emitRoom(io, room);
        ack?.({ code: room.code, gameId });
      } catch (err) {
        ack?.({ error: err.message });
      }
    });

    socket.on('room:join', ({ code } = {}, ack) => {
      const target = rooms.get(String(code || '').toUpperCase());
      if (!target) return ack?.({ error: 'Room not found.' });

      const existingPlayer = target.players.find((p) => p.userId === user.id);
      if (
        existingPlayer &&
        existingPlayer.connected &&
        existingPlayer.socketId &&
        existingPlayer.socketId !== socket.id
      ) {
        socket.emit('session:conflict', {
          code: target.code,
          username: user.username,
        });
        return ack?.({ conflict: true });
      }

      if (existingPlayer) {
        existingPlayer.connected = true;
        existingPlayer.socketId = socket.id;
        socket.join(`room:${target.code}`);
        socket.data.roomCode = target.code;
        emitRoom(io, target);
        return ack?.({ code: target.code });
      }

      const game = getGame(target.gameId);
      if (target.status !== 'lobby') {
        return ack?.({ error: 'That game has already started.' });
      }

      if (
        target.gameId === 'ludo' &&
        target.settings?.twoColorMode &&
        target.players.length >= 2
      ) {
        return ack?.({
          error: 'This room is set to 2-color mode and is full.',
        });
      }

      if (target.players.length >= (game?.MAX_PLAYERS ?? 2)) {
        return ack?.({ error: 'That room is full.' });
      }

      target.players.push({
        userId: user.id,
        username: user.username,
        avatarSeed: user.avatar_seed,
        avatarUrl: user.avatar_url || null,
        ready: false,
        connected: true,
        socketId: socket.id,
      });

      target.emptySince = null;
      normalizeLudoSettings(target);
      socket.join(`room:${target.code}`);
      socket.data.roomCode = target.code;
      emitRoom(io, target);
      ack?.({ code: target.code });
    });

    socket.on('room:settings', ({ settings } = {}, ack) => {
      const room = rooms.get(socket.data.roomCode);
      if (!room) return ack?.({ error: 'Room not found.' });
      if (room.hostId !== user.id) {
        return ack?.({ error: 'Only the host can change settings.' });
      }
      if (room.status !== 'lobby') {
        return ack?.({ error: 'Settings can only be changed in the lobby.' });
      }
      if (room.gameId !== 'ludo') {
        return ack?.({ error: 'No settings for this game.' });
      }

      const next = { ...room.settings };

      if (typeof settings?.extraRollOnSix === 'boolean') {
        next.extraRollOnSix = settings.extraRollOnSix;
      }

      if (typeof settings?.twoColorMode === 'boolean') {
        if (settings.twoColorMode && room.players.length !== 2) {
          return ack?.({
            error: '2-color mode requires exactly 2 players.',
          });
        }
        next.twoColorMode = settings.twoColorMode;
      }

      room.settings = next;
      normalizeLudoSettings(room);
      emitRoom(io, room);
      ack?.({ ok: true });
    });

    socket.on('room:color-claim', ({ color } = {}, ack) => {
      const room = rooms.get(socket.data.roomCode);
      if (!room) return ack?.({ error: 'Room not found.' });
      if (room.gameId !== 'ludo') {
        return ack?.({ error: 'No colors for this game.' });
      }
      if (room.status !== 'lobby') {
        return ack?.({ error: 'Colors can only be claimed in the lobby.' });
      }

      const available = ludoAvailableColors(room);
      if (!available.includes(color)) {
        return ack?.({ error: 'That color is not available.' });
      }

      const required = ludoRequiredColors(room);
      if (!room.colorClaims) room.colorClaims = {};
      const current = room.colorClaims[user.id] || [];

      const claimedByOther = Object.entries(room.colorClaims).find(
        ([uid, cols]) => uid !== user.id && cols.includes(color)
      );
      if (claimedByOther) {
        return ack?.({ error: 'That color is already claimed.' });
      }

      let next;
      if (current.includes(color)) {
        next = current.filter((c) => c !== color);
      } else {
        if (current.length >= required) {
          return ack?.({
            error: `You can only claim ${required} color(s).`,
          });
        }
        next = [...current, color];
      }

      room.colorClaims[user.id] = next;
      normalizeLudoClaims(room);
      emitRoom(io, room);
      ack?.({ ok: true });
    });

    socket.on('room:jam:set', ({ url } = {}, ack) => {
      const room = rooms.get(socket.data.roomCode);
      if (!room) return ack?.({ error: 'Room not found.' });

      const clean = String(url || '').trim();
      if (!clean) return ack?.({ error: 'Paste a Spotify Jam link first.' });
      if (!isValidSpotifyUrl(clean)) {
        return ack?.({
          error: 'That is not a valid Spotify link (open.spotify.com or spotify.link).',
        });
      }

      const current = room.spotifyJam;
      const canReplace =
        !current ||
        current.sharedBy === user.id ||
        room.hostId === user.id;

      if (!canReplace) {
        return ack?.({
          error: 'Only the person who shared the Jam or the host can replace it.',
        });
      }

      room.spotifyJam = {
        url: clean,
        sharedBy: user.id,
        sharedByName: user.username,
        sharedAt: Date.now(),
      };
      emitRoom(io, room);
      ack?.({ ok: true });
    });

    socket.on('room:jam:clear', (_payload, ack) => {
      const room = rooms.get(socket.data.roomCode);
      if (!room) return ack?.({ error: 'Room not found.' });
      const current = room.spotifyJam;
      if (!current) return ack?.({ ok: true });

      const canClear =
        current.sharedBy === user.id || room.hostId === user.id;
      if (!canClear) {
        return ack?.({
          error: 'Only the person who shared the Jam or the host can remove it.',
        });
      }

      room.spotifyJam = null;
      emitRoom(io, room);
      ack?.({ ok: true });
    });

    socket.on('room:ready', ({ ready } = {}) => {
      const room = rooms.get(socket.data.roomCode);
      if (!room) return;
      const p = room.players.find((pl) => pl.userId === user.id);
      if (!p) return;
      p.ready = !!ready;
      emitRoom(io, room);
    });

    socket.on('room:start', (_payload, ack) => {
      const room = rooms.get(socket.data.roomCode);
      if (!room) return ack?.({ error: 'Room not found.' });
      if (room.hostId !== user.id) {
        return ack?.({ error: 'Only the host can start.' });
      }

      const game = getGame(room.gameId);
      if (room.players.length < (game?.MIN_PLAYERS ?? 2)) {
        return ack?.({
          error: `Need at least ${game?.MIN_PLAYERS ?? 2} players.`,
        });
      }

      if (
        room.gameId === 'ludo' &&
        room.settings?.twoColorMode &&
        room.players.length !== 2
      ) {
        return ack?.({
          error: '2-color mode requires exactly 2 players.',
        });
      }

      if (!room.players.every((p) => p.ready)) {
        return ack?.({ error: 'All players must be ready.' });
      }

      startGame(io, room);
      ack?.({ ok: true });
    });

    socket.on('room:rematch', () => {
      const room = rooms.get(socket.data.roomCode);
      if (!room || room.hostId !== user.id) return;
      room.status = 'lobby';
      room.game = null;
      room.result = null;
      room.players.forEach((p) => {
        p.ready = false;
      });
      normalizeLudoSettings(room);
      emitRoom(io, room);
    });

    socket.on('room:leave', () => leaveRoom(io, socket, user.id));

    socket.on('game:move', (action, ack) => {
      const room = rooms.get(socket.data.roomCode);
      if (!room || !room.game) return ack?.({ error: 'No active game.' });
      if (room.status !== 'playing') {
        socket.emit('notice', { type: 'error', message: 'The game is over.' });
        return ack?.({ error: 'The game is over.' });
      }
      const game = getGame(room.gameId);
      const res = game.applyMove(room.game, user.id, action);
      if (!res.ok) {
        socket.emit('notice', { type: 'error', message: res.error });
        ack?.({ error: res.error });
        return;
      }

      room.game = res.state;
      if (game.isOver(room.game)) {
        finishGame(io, room);
      } else {
        emitRoom(io, room);
        if (room.game.phase === 'no-moves' && room.game.autoAdvanceAt) {
          scheduleNoMovesAdvance(io, room, room.game);
        }
      }
      ack?.({ ok: true });
    });

    socket.on('lobby:chat', ({ text } = {}) => {
      const room = rooms.get(socket.data.roomCode);
      if (!room) return;
      const clean = String(text || '').trim().slice(0, 200);
      if (!clean) return;
      io.to(`room:${room.code}`).emit('chat:message', {
        userId: user.id,
        username: user.username,
        text: clean,
        at: Date.now(),
      });
    });

    socket.on('matchmaking:find', ({ gameId } = {}) => {
      if (roomOf(user.id)) {
        return socket.emit('notice', {
          type: 'error',
          message: 'You are already in a room.',
        });
      }

      const game = getGame(gameId);
      if (!game) {
        return socket.emit('notice', { type: 'error', message: 'Unknown game.' });
      }

      const qEntries = getQueue(gameId);
      if (qEntries.some((e) => e.userId === user.id)) return;

      qEntries.push({
        userId: user.id,
        username: user.username,
        avatarSeed: user.avatar_seed,
        avatarUrl: user.avatar_url || null,
        socketId: socket.id,
      });

      socket.emit('matchmaking:status', { searching: true, gameId });
      tryMatch(io, gameId);
    });

    socket.on('matchmaking:cancel', ({ gameId } = {}) => {
      const qEntries = queues.get(gameId);
      if (qEntries) {
        const i = qEntries.findIndex((e) => e.userId === user.id);
        if (i !== -1) qEntries.splice(i, 1);
      }
      socket.emit('matchmaking:status', { searching: false });
    });

    socket.on('disconnect', () => {
      for (const qEntries of queues.values()) {
        const i = qEntries.findIndex((e) => e.userId === user.id);
        if (i !== -1) qEntries.splice(i, 1);
      }

      const room = rooms.get(socket.data.roomCode);
      if (!room) return;
      const p = room.players.find((pl) => pl.userId === user.id);
      if (p && p.socketId === socket.id) {
        p.connected = false;
      }
      if (room.players.every((pl) => !pl.connected)) {
        room.emptySince = Date.now();
      }
      emitRoom(io, room);
    });
  });

  setInterval(() => {
    const now = Date.now();
    for (const [code, room] of rooms) {
      if (room.emptySince && now - room.emptySince > 90_000) {
        rooms.delete(code);
      }
    }
  }, 30_000).unref();

  return io;
}