import { Router } from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { OAuth2Client } from 'google-auth-library';

import {
  q,
  publicUser,
  createUser,
  createGuest,
  createSession,
  uniqueUsername,
  userFromToken,
  verifyPassword,
} from '../auth.js';

const router = Router();

const COOKIE = 'gp_session';
const STATE_COOKIE = 'gp_oauth_state';

const COOKIE_OPTS = {
  httpOnly: true,
  sameSite: 'lax',
  path: '/',
  maxAge: 1000 * 60 * 60 * 24 * 30,
  secure: process.env.NODE_ENV === 'production',
};

const STATE_COOKIE_OPTS = {
  httpOnly: true,
  sameSite: 'lax',
  path: '/api/auth/google',
  maxAge: 1000 * 60 * 10,
  secure: process.env.NODE_ENV === 'production',
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_RE = /^[A-Za-z0-9_]{3,16}$/;

function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function safeRedirect(input) {
  const value = String(input || '/app');
  return value.startsWith('/') && !value.startsWith('//') ? value : '/app';
}

function clientUrl() {
  return process.env.CLIENT_URL || 'https://orbit-arena-b3y3.onrender.com/api/auth/google/callback';
}

function redirectOAuthError(res, code) {
  res.redirect(`${clientUrl()}/auth?error=${encodeURIComponent(code)}`);
}

function googleClient() {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI } = process.env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !GOOGLE_REDIRECT_URI) {
    return null;
  }
  return new OAuth2Client(
    GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET,
    GOOGLE_REDIRECT_URI
  );
}

/* ---------------- Email + password ---------------- */

router.post('/register', (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const password = req.body?.password;
  const username = req.body?.username;

  if (!EMAIL_RE.test(email)) {
    return res.status(400).json({ error: 'Enter a valid email address.' });
  }
  if (!password || password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  }
  if (!USERNAME_RE.test(username || '')) {
    return res.status(400).json({
      error: 'Username must be 3–16 letters, numbers, or underscores.',
    });
  }
  if (q.byEmail.get(email)) {
    return res.status(409).json({ error: 'That email is already registered.' });
  }
  if (q.byUsername.get(username)) {
    return res.status(409).json({ error: 'That username is taken.' });
  }

  const user = createUser({ email, username, password });
  res.cookie(COOKIE, createSession(user.id), COOKIE_OPTS);
  res.json({ user: publicUser(user) });
});

router.post('/login', (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const password = req.body?.password || '';
  const user = q.byEmail.get(email);

  if (!user || !verifyPassword(user, password)) {
    return res.status(401).json({ error: 'Incorrect email or password.' });
  }

  res.cookie(COOKIE, createSession(user.id), COOKIE_OPTS);
  res.json({ user: publicUser(user) });
});

router.post('/logout', (req, res) => {
  const token = req.cookies?.[COOKIE];
  if (token) q.deleteSession.run(token);
  res.clearCookie(COOKIE, { path: '/' });
  res.json({ ok: true });
});

/* ---------------- Guest + guest upgrade ---------------- */

router.post('/guest', (_req, res) => {
  const user = createGuest();
  res.cookie(COOKIE, createSession(user.id), COOKIE_OPTS);
  res.json({ user: publicUser(user) });
});

router.post('/upgrade', (req, res) => {
  const current = userFromToken(req.cookies?.[COOKIE]);
  if (!current) return res.status(401).json({ error: 'Not signed in.' });
  if (!current.is_guest) {
    return res.status(400).json({ error: 'This account is already registered.' });
  }

  const email = normalizeEmail(req.body?.email);
  const password = req.body?.password;
  const username = req.body?.username;

  if (!EMAIL_RE.test(email)) {
    return res.status(400).json({ error: 'Enter a valid email address.' });
  }
  if (!password || password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  }
  if (!USERNAME_RE.test(username || '')) {
    return res.status(400).json({
      error: 'Username must be 3–16 letters, numbers, or underscores.',
    });
  }
  if (q.byEmail.get(email)) {
    return res.status(409).json({ error: 'That email is already registered.' });
  }

  const existingName = q.byUsername.get(username);
  if (existingName && existingName.id !== current.id) {
    return res.status(409).json({ error: 'That username is taken.' });
  }

  q.upgradeUser.run(email, username, bcrypt.hashSync(password, 10), current.id);
  res.json({ user: publicUser(q.byId.get(current.id)) });
});

/* ---------------- Google OAuth ---------------- */

router.get('/google', (req, res) => {
  const client = googleClient();
  if (!client) {
    return redirectOAuthError(res, 'google_not_configured');
  }

  const redirect = safeRedirect(req.query.redirect);
  const link = req.query.link === '1';
  const state = crypto.randomBytes(24).toString('hex');

  res.cookie(
    STATE_COOKIE,
    JSON.stringify({ state, redirect, link }),
    STATE_COOKIE_OPTS
  );

  const url = client.generateAuthUrl({
    access_type: 'online',
    scope: ['openid', 'email', 'profile'],
    prompt: 'select_account',
    state,
    include_granted_scopes: true,
  });

  res.redirect(url);
});

router.get('/google/callback', async (req, res) => {
  const client = googleClient();
  if (!client) {
    return redirectOAuthError(res, 'google_not_configured');
  }

  const rawState = req.cookies?.[STATE_COOKIE];
  res.clearCookie(STATE_COOKIE, { path: '/api/auth/google' });

  if (req.query.error) {
    return redirectOAuthError(res, 'google_cancelled');
  }

  if (!rawState) {
    return redirectOAuthError(res, 'oauth_state');
  }

  let saved;
  try {
    saved = JSON.parse(rawState);
  } catch {
    return redirectOAuthError(res, 'oauth_state');
  }

  const { code, state } = req.query;
  if (!code || !state || state !== saved.state) {
    return redirectOAuthError(res, 'oauth_state');
  }

  try {
    const { tokens } = await client.getToken(String(code));
    if (!tokens.id_token) {
      return redirectOAuthError(res, 'google_no_id_token');
    }

    const ticket = await client.verifyIdToken({
      idToken: tokens.id_token,
      audience: process.env.GOOGLE_CLIENT_ID,
    });

    const payload = ticket.getPayload();
    if (!payload?.email || payload.email_verified !== true) {
      return redirectOAuthError(res, 'google_email_unverified');
    }

    const googleId = payload.sub;
    const email = normalizeEmail(payload.email);

    const currentToken = req.cookies?.[COOKIE];
    const current = currentToken ? userFromToken(currentToken) : null;

    let user = null;

    /* Explicit link flow: guest or logged-in user is linking Google to
       their current account. Preserves the same users.id. */
    if (saved.link && current) {
      if (current.google_id && current.google_id !== googleId) {
        return redirectOAuthError(res, 'google_already_linked');
      }

      const emailOwner = q.byEmailCI.get(email);
      if (emailOwner && emailOwner.id !== current.id) {
        return redirectOAuthError(res, 'google_email_conflict');
      }

      const googleOwner = q.byGoogleId.get(googleId);
      if (googleOwner && googleOwner.id !== current.id) {
        return redirectOAuthError(res, 'google_email_conflict');
      }

      if (current.email && current.email.toLowerCase() !== email) {
        return redirectOAuthError(res, 'google_email_mismatch');
      }

      q.linkGoogleToUser.run(googleId, email, current.id);
      user = q.byId.get(current.id);
    } else {
      /* Normal Google login: find by Google ID, then by email. */
      user = q.byGoogleId.get(googleId);

      if (!user) {
        const emailOwner = q.byEmailCI.get(email);
        if (emailOwner) {
          if (emailOwner.google_id && emailOwner.google_id !== googleId) {
            return redirectOAuthError(res, 'google_email_conflict');
          }
          q.setGoogleId.run(googleId, emailOwner.id);
          user = q.byId.get(emailOwner.id);
        }
      }

      /* A guest who signs in with Google keeps the same user id,
         so their stats and room seat survive. */
      if (!user && current?.is_guest) {
        const emailOwner = q.byEmailCI.get(email);
        if (emailOwner && emailOwner.id !== current.id) {
          return redirectOAuthError(res, 'google_email_conflict');
        }

        const googleOwner = q.byGoogleId.get(googleId);
        if (googleOwner && googleOwner.id !== current.id) {
          return redirectOAuthError(res, 'google_email_conflict');
        }

        q.linkGoogleToUser.run(googleId, email, current.id);
        user = q.byId.get(current.id);
      }

      if (!user) {
        const rawUsername = payload.name || email.split('@')[0] || 'player';
        const username = uniqueUsername(rawUsername);

        user = createUser({
          email,
          username,
          password: null,
          isGuest: false,
          googleId,
        });
      }
    }

    res.cookie(COOKIE, createSession(user.id), COOKIE_OPTS);
    res.redirect(`${clientUrl()}${safeRedirect(saved.redirect)}`);
  } catch (err) {
    console.error('Google OAuth callback failed', err);
    return redirectOAuthError(res, 'google_failed');
  }
});

/* ---------------- Placeholders ---------------- */

router.post('/forgot-password', (_req, res) => {
  res.json({
    ok: true,
    message: 'If that email exists, a reset link has been sent.',
  });
});

router.get('/oauth/:provider', (req, res) => {
  res.status(501).json({
    error: `${req.params.provider} OAuth is not configured yet.`,
  });
});

export default router;