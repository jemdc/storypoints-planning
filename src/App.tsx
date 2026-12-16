import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { ensureUser } from './firebase';
import Home from './Home';
import Room from './Room';

const roomFromPath = () => location.pathname.match(/^\/r\/([a-z0-9]+)\/?$/)?.[1] ?? null;

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState('');
  const [roomId, setRoomId] = useState(roomFromPath);

  useEffect(() => {
    ensureUser().then(setUser, (e) => setError(String(e?.message ?? e)));
    const onPop = () => setRoomId(roomFromPath());
    addEventListener('popstate', onPop);
    return () => removeEventListener('popstate', onPop);
  }, []);

  if (error) return <main className="center"><p className="error">Could not connect: {error}</p></main>;
  if (!user) return <main className="center"><p className="muted">Connecting…</p></main>;
  return roomId ? <Room key={roomId} roomId={roomId} uid={user.uid} /> : <Home uid={user.uid} />;
}
