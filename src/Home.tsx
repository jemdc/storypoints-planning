import { useState } from 'react';
import { ref, serverTimestamp, set } from 'firebase/database';
import { db } from './firebase';
import { getSavedName, navigate, saveName } from './deck';

const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';
const newRoomId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => ALPHABET[b % ALPHABET.length]).join('');

export default function Home({ uid }: { uid: string }) {
  const [name, setName] = useState(getSavedName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    setBusy(true);
    setError('');
    try {
      saveName(n);
      const id = newRoomId();
      await set(ref(db, `rooms/${id}/meta`), { hostId: uid, createdAt: serverTimestamp(), revealed: false });
      navigate(`/r/${id}`);
    } catch (err) {
      setError(String((err as Error).message ?? err));
      setBusy(false);
    }
  }

  return (
    <main className="center">
      <form className="panel" onSubmit={create}>
        <h1>🃏 Story Points Planning Online</h1>
        <label>
          Your name
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoFocus required />
        </label>
        <button className="primary" disabled={busy || !name.trim()}>
          {busy ? 'Creating…' : 'Create room'}
        </button>
        {error && <p className="error">{error}</p>}
        <p className="muted small">To join an existing room, open the link its creator shares.</p>
      </form>
    </main>
  );
}
