import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './AuthContext';
import { RoomProvider } from './RoomContext';
import { ThemeProvider } from './ThemeContext';

import Landing from './pages/Landing';
import AuthPage from './pages/AuthPage';
import Hub from './pages/Hub';
import JoinPage from './pages/JoinPage';
import RoomPage from './pages/RoomPage';
import Settings from './pages/Settings';

export default function App() {
  return (
    <BrowserRouter>
      <ThemeProvider>
        <AuthProvider>
          <RoomProvider>
            <Routes>
              <Route path="/" element={<Landing />} />
              <Route path="/auth" element={<AuthPage />} />
              <Route path="/join/:code" element={<JoinPage />} />
              <Route path="/app" element={<RequireAuth><Hub /></RequireAuth>} />
              <Route
                path="/app/settings"
                element={<RequireAuth><Settings /></RequireAuth>}
              />
              <Route path="/room/:code" element={<RequireAuth><RoomPage /></RequireAuth>} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </RoomProvider>
        </AuthProvider>
      </ThemeProvider>
    </BrowserRouter>
  );
}

function RequireAuth({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="center-screen">Loading…</div>;
  if (!user) return <Navigate to="/auth" replace />;
  return children;
}