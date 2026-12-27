import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { db } from './db.js';

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30;

export const q = {
  insertUser: db.prepare(`
    INSERT INTO users
      (id, email, username, password_hash, is_guest, avatar_seed, created_at, google_id)
    VALUES
      (@id, @email, @username, @password_hash, @is_guest, @avatar_seed, @created_at, @google_id)`),

  byEmail: db.prepare(`SELECT * FROM users WHERE email = ?`),
  byEmailCI: db.prepare(`SELECT * FROM users WHERE lower(email) = lower(?)`),
  byGoogleId: db.prepare(`SELECT * FROM users WHERE google_id = ?`),
  byId: db.prepare(`SELECT * FROM users WHERE id = ?`),
  byUsername: db.prepare(`SELECT * FROM users WHERE username = ? COLLATE NOCASE`),

  setGoogleId: db.prepare(`UPDATE users SET google_id = ? WHERE id = ?`),
  linkGoogleToUser: db.prepare(`
    UPDATE users SET google_id = ?, email = ?, is_guest = 0 WHERE id = ?`),
  upgradeUser: db.prepare(`
    UPDATE users SET email = ?, username = ?, password_hash = ?, is_guest = 0 WHERE id = ?`),

  updateUsername: db.prepare(`UPDATE users SET username = ? WHERE id = ?`),
  updateAvatarUrl: db.prepare(`UPDATE users SET avatar_url = ? WHERE id = ?`),

  insertSession: db.prepare(`
    INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)`),
  getSession: db.prepare(`
    SELECT s.expires_at, u.*
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token = ?`),
  deleteSession: db.prepare(`DELETE FROM sessions WHERE token = ?`),

  insertStats: db.prepare(`INSERT OR IGNORE INTO player_stats (user_id) VALUES (?)`),
  stats: db.prepare(`
    SELECT games, wins, losses, draws, xp FROM player_stats WHERE user_id = ?`),
  recentMatches: db.prepare(`
    SELECT m.id, m.game, m.mode, m.result, m.ended_at, mp.outcome
    FROM match_players mp JOIN matches m ON m.id = mp.match_id
    WHERE mp.user_id = ?
    ORDER BY m.ended_at DESC
    LIMIT 10`),
  recordMatch: db.prepare(`
    INSERT INTO matches (id, game, mode, winner_id, result, started_at, ended_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`),
  recordMatchPlayer: db.prepare(`
    INSERT INTO match_players (match_id, user_id, outcome) VALUES (?, ?, ?)`),
  bumpStats: db.prepare(`
    UPDATE player_stats SET
      games = games + 1,
      wins  = wins  + @win,
      losses = losses + @loss,
      draws = draws + @draw,
      xp    = xp    + @xp
    WHERE user_id = @user_id`),
};

export function publicUser(u) {
  return {
    id: u.id,
    username: u.username,
    email: u.email ?? null,
    isGuest: !!u.is_guest,
    hasGoogle: !!u.google_id,
    avatarSeed: u.avatar_seed,
    avatarUrl: u.avatar_url || null,
  };
}

export function createUser({
  email = null,
  username,
  password = null,
  isGuest = false,
  googleId = null,
}) {
  const id = crypto.randomUUID();
  const password_hash = password ? bcrypt.hashSync(password, 10) : null;
  const avatar_seed = crypto.randomBytes(8).toString('hex');

  q.insertUser.run({
    id,
    email,
    username,
    password_hash,
    is_guest: isGuest ? 1 : 0,
    avatar_seed,
    created_at: Date.now(),
    google_id: googleId,
  });
  q.insertStats.run(id);
  return q.byId.get(id);
}

export function createGuest() {
  let username;
  do {
    username = `Guest${crypto.randomInt(1000, 9999)}`;
  } while (q.byUsername.get(username));
  return createUser({ username, isGuest: true });
}

export function uniqueUsername(raw) {
  let base = String(raw || 'player')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 16);

  if (base.length < 3) {
    base = `player${crypto.randomInt(1000, 9999)}`;
  }

  let candidate = base;
  let n = 1;
  while (q.byUsername.get(candidate)) {
    const suffix = String(n++);
    candidate = `${base.slice(0, 16 - suffix.length)}${suffix}`;
  }
  return candidate;
}

export function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  q.insertSession.run(token, userId, now, now + SESSION_TTL_MS);
  return token;
}

export function userFromToken(token) {
  if (!token) return null;
  const row = q.getSession.get(token);
  if (!row) return null;

  if (row.expires_at < Date.now()) {
    q.deleteSession.run(token);
    return null;
  }

  const { expires_at, ...user } = row;
  return user;
}

export function verifyPassword(user, password) {
  if (!user?.password_hash) return false;
  return bcrypt.compareSync(password, user.password_hash);
}