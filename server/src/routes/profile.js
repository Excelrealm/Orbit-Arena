import { Router } from 'express';
import { q, userFromToken, publicUser } from '../auth.js';
import profileRoutes from './routes/profile.js';

const router = Router();
const COOKIE = 'gp_session';

export const PRESET_AVATARS = [
  'monster',
  'robot',
  'fox',
  'frog',
  'ghost',
  'cat',
  'alien',
  'bear',
  'banana'
];

const USERNAME_RE = /^[A-Za-z0-9_-]{3,20}$/;
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const MAX_BASE64_LEN = Math.ceil((MAX_AVATAR_BYTES * 4) / 3) + 100;
const DATA_URI_RE = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/;

function readUser(req) {
  const token = req.cookies?.[COOKIE];
  return token ? userFromToken(token) : null;
}

function validateAvatar(avatar) {
  if (avatar === null) return { ok: true, url: null };
  if (!avatar || typeof avatar !== 'object') {
    return { ok: false, error: 'Invalid avatar payload.' };
  }
  const { type, value } = avatar;

  if (type === 'seed') return { ok: true, url: null };

  if (type === 'preset') {
    if (typeof value !== 'string' || !PRESET_AVATARS.includes(value)) {
      return { ok: false, error: 'Unknown preset avatar.' };
    }
    return { ok: true, url: `/avatars/${value}.svg` };
  }

  if (type === 'custom') {
    if (typeof value !== 'string') {
      return { ok: false, error: 'Invalid image data.' };
    }
    if (value.length > MAX_BASE64_LEN) {
      return { ok: false, error: 'Image is too large (max 2 MB).' };
    }
    const m = value.match(DATA_URI_RE);
    if (!m) {
      return { ok: false, error: 'Image must be PNG, JPEG, or WebP.' };
    }
    const base64 = m[2];
    const decoded = Math.floor((base64.length * 3) / 4);
    if (decoded > MAX_AVATAR_BYTES) {
      return { ok: false, error: 'Image is too large (max 2 MB).' };
    }
    return { ok: true, url: value };
  }

  return { ok: false, error: 'Unknown avatar type.' };
}

router.get('/presets', (_req, res) => {
  res.json({ presets: PRESET_AVATARS });
});

router.patch('/', (req, res) => {
  const user = readUser(req);
  if (!user) return res.status(401).json({ error: 'Not signed in.' });

  const { username, avatar } = req.body || {};
  const errors = [];
  const updates = {};

  if (username !== undefined) {
    const clean = String(username).trim();
    if (clean.length === 0) {
      errors.push('Username cannot be empty.');
    } else if (clean === user.username) {
      // unchanged
    } else if (!USERNAME_RE.test(clean)) {
      errors.push(
        'Username must be 3–20 characters: letters, numbers, _ or - only.'
      );
    } else {
      const existing = q.byUsername.get(clean);
      if (existing && existing.id !== user.id) {
        errors.push('That username is already taken.');
      } else {
        updates.username = clean;
      }
    }
  }

  if (avatar !== undefined) {
    const result = validateAvatar(avatar);
    if (!result.ok) errors.push(result.error);
    else updates.avatar_url = result.url;
  }

  if (errors.length > 0) {
    return res.status(400).json({ error: errors.join(' ') });
  }

  try {
    if (updates.username !== undefined) {
      q.updateUsername.run(updates.username, user.id);
    }
    if (updates.avatar_url !== undefined) {
      q.updateAvatarUrl.run(updates.avatar_url, user.id);
    }
  } catch (err) {
    return res.status(500).json({ error: 'Could not save profile.' });
  }

  const fresh = q.byId.get(user.id);
  return res.json({ user: publicUser(fresh) });
});

export default router;