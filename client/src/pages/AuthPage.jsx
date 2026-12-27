import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../AuthContext';

const OAUTH_ERRORS = {
  google_not_configured: 'Google sign-in is not configured yet.',
  google_cancelled: 'Google sign-in was cancelled.',
  oauth_state: 'Google sign-in expired. Please try again.',
  google_no_id_token: 'Google did not return an identity token. Please try again.',
  google_email_unverified: 'Your Google email is not verified.',
  google_email_conflict: 'That Google email is already linked to another account.',
  google_email_mismatch: 'Use the Google account that matches your current email.',
  google_already_linked: 'This account is already linked to a different Google account.',
  google_failed: 'Google sign-in failed. Please try again.',
};

export default function AuthPage() {
  const [params] = useSearchParams();
  const next = params.get('next') || '/app';
  const oauthErrorCode = params.get('error');

  const [mode, setMode] = useState(params.get('mode') === 'signup' ? 'signup' : 'login');
  const [form, setForm] = useState({ email: '', password: '', username: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  const { user, loading, refresh } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!loading && user) navigate(next, { replace: true });
  }, [loading, user, next, navigate]);

  function update(field) {
    return (e) => setForm((f) => ({ ...f, [field]: e.target.value }));
  }

  async function submit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (mode === 'login') {
        await api('/auth/login', {
          method: 'POST',
          body: { email: form.email, password: form.password },
        });
      } else {
        await api('/auth/register', {
          method: 'POST',
          body: { email: form.email, password: form.password, username: form.username },
        });
      }
      await refresh();
      navigate(next, { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function playAsGuest() {
    setError('');
    setBusy(true);
    try {
      await api('/auth/guest', { method: 'POST' });
      await refresh();
      navigate(next, { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function forgot() {
    if (!form.email) return setError('Enter your email first.');
    await api('/auth/forgot-password', { method: 'POST', body: { email: form.email } }).catch(() => {});
    setNotice('If that email exists, a reset link has been sent.');
  }

  const googleHref = `/api/auth/google?redirect=${encodeURIComponent(next)}`;
  const oauthError = oauthErrorCode
    ? OAUTH_ERRORS[oauthErrorCode] || OAUTH_ERRORS.google_failed
    : '';

  return (
    <div className="page">
      <header className="topbar">
        <Link to="/" className="brand">◆ Orbit Arena</Link>
      </header>

      <main className="wrap auth-wrap">
        <div className="card auth-card">
          <div className="tabs">
            <button
              className={`tab ${mode === 'login' ? 'active' : ''}`}
              onClick={() => { setMode('login'); setError(''); }}
            >
              Log in
            </button>
            <button
              className={`tab ${mode === 'signup' ? 'active' : ''}`}
              onClick={() => { setMode('signup'); setError(''); }}
            >
              Sign up
            </button>
          </div>

          {oauthError && <p className="error">{oauthError}</p>}

          <form onSubmit={submit} className="stack gap-12">
            {mode === 'signup' && (
              <label className="field">
                <span>Username</span>
                <input
                  value={form.username}
                  onChange={update('username')}
                  placeholder="player_one"
                  autoComplete="username"
                  required
                />
              </label>
            )}

            <label className="field">
              <span>Email</span>
              <input
                type="email"
                value={form.email}
                onChange={update('email')}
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
                onChange={update('password')}
                placeholder={mode === 'signup' ? 'At least 8 characters' : '••••••••'}
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                required
              />
            </label>

            {error && <p className="error">{error}</p>}
            {notice && <p className="notice">{notice}</p>}

            <button className="btn btn-primary btn-lg" disabled={busy}>
              {busy ? 'Please wait…' : mode === 'login' ? 'Log in' : 'Create account'}
            </button>
          </form>

          {mode === 'login' && (
            <button className="link-btn" onClick={forgot}>Forgot password?</button>
          )}

          <div className="divider"><span>or</span></div>

          <div className="stack gap-8">
            <a className="btn" href={googleHref}>
              Continue with Google
            </a>
            <button className="btn" disabled title="OAuth not configured yet">
              Continue with Discord
            </button>
            <button className="btn btn-ghost" onClick={playAsGuest} disabled={busy}>
              Play as guest
            </button>
          </div>

          <p className="muted small">
            Guests keep their progress in this browser and can upgrade to a full account later
            without losing stats.
          </p>
        </div>
      </main>
    </div>
  );
}