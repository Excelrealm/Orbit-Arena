import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { getSocket } from '../socket';
import { useAuth } from '../AuthContext';

export default function JoinPage() {
  const { code } = useParams();
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const socket = getSocket();
  const [error, setError] = useState('');

  useEffect(() => {
    if (loading) return;

    if (!user) {
      navigate(`/auth?next=${encodeURIComponent(`/join/${code}`)}`, { replace: true });
      return;
    }

    socket.emit('room:join', { code: code.toUpperCase() }, (res) => {
      if (res?.error) return setError(res.error);
      navigate(`/room/${res.code}`, { replace: true });
    });
  }, [loading, user, code, navigate, socket]);

  return (
    <div className="center-screen stack gap-12">
      {error ? (
        <>
          <p className="error">{error}</p>
          <button className="btn" onClick={() => navigate('/app')}>Back to Hub</button>
        </>
      ) : (
        <>
          <span className="spinner" />
          <p className="muted">Joining room {code.toUpperCase()}…</p>
        </>
      )}
    </div>
  );
}