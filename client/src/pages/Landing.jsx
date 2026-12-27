import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../AuthContext';

export default function Landing() {
  const { user } = useAuth();
  const navigate = useNavigate();

  return (
    <div className="page">
      <header className="topbar">
        <div className="brand">◆ Orbit Arena</div>
        <div className="row gap-8">
          {user ? (
            <button className="btn btn-primary" onClick={() => navigate('/app')}>Continue to Hub</button>
          ) : (
            <>
              <Link className="btn btn-ghost" to="/auth">Log in</Link>
              <Link className="btn btn-primary" to="/auth?mode=signup">Play Now</Link>
            </>
          )}
        </div>
      </header>

      <main className="wrap hero">
        <div className="hero-copy">
          <p className="eyebrow">Global multiplayer · one account</p>
          <h1>Play together from anywhere, without losing your progress.</h1>
          <p className="muted">
            One account carries your identity, friends, stats, and match history across every device
            and every session. Jump in with Quick Match or invite a friend with a room code.
          </p>

          <div className="row gap-12 wrap-row">
            <Link className="btn btn-primary btn-lg" to={user ? '/app' : '/auth?mode=signup'}>
              {user ? 'Go to Hub' : 'Play Now'}
            </Link>
            <Link className="btn btn-lg" to="/auth">I already have an account</Link>
          </div>

          <ul className="feature-list">
            <li>Instant global matchmaking</li>
            <li>Private rooms with shareable invite links</li>
            <li>Reconnect without losing your match</li>
            <li>Desktop and mobile browsers</li>
          </ul>
        </div>

        <div className="hero-art" aria-hidden="true">
          <div className="preview-board">
            {Array.from({ length: 42 }, (_, i) => (
              <span
                key={i}
                className={`cell ${[9, 16, 23, 30].includes(i) ? 'p1' : ''} ${[10, 17, 24, 31].includes(i) ? 'p2' : ''}`}
              />
            ))}
          </div>
        </div>
      </main>

      <footer className="wrap footer muted">
        <span>© {new Date().getFullYear()} Orbit Arena</span>
        <span>One account per player · Cross-device continuity</span>
      </footer>
    </div>
  );
}