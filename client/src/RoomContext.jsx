import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { getSocket } from './socket';
import { useAuth } from './AuthContext';

const RoomCtx = createContext(null);
export const useRoom = () => useContext(RoomCtx);

export function RoomProvider({ children }) {
  const { user } = useAuth();
  const [room, setRoom] = useState(null);
  const [chat, setChat] = useState([]);
  const [connection, setConnection] = useState('offline');

  useEffect(() => {
    const s = getSocket();

    const onConnect = () => setConnection('online');
    const onDisconnect = () => setConnection('reconnecting');
    const onConnectError = () => setConnection('offline');
    const onRoom = (r) => setRoom(r);
    const onChat = (m) => setChat(prev => [...prev.slice(-49), m]);

    s.on('connect', onConnect);
    s.on('disconnect', onDisconnect);
    s.on('connect_error', onConnectError);
    s.on('room:state', onRoom);
    s.on('chat:message', onChat);

    if (s.connected) setConnection('online');

    return () => {
      s.off('connect', onConnect);
      s.off('disconnect', onDisconnect);
      s.off('connect_error', onConnectError);
      s.off('room:state', onRoom);
      s.off('chat:message', onChat);
    };
  }, []);

  useEffect(() => {
    if (!user) {
      setRoom(null);
      setChat([]);
    }
  }, [user]);

  const value = useMemo(
    () => ({ room, chat, connection, setRoom, setChat }),
    [room, chat, connection]
  );

  return <RoomCtx.Provider value={value}>{children}</RoomCtx.Provider>;
}