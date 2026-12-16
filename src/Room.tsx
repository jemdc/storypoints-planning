import { useEffect, useMemo, useState } from 'react';
import {
  get,
  onDisconnect,
  onValue,
  push,
  ref,
  serverTimestamp,
  set,
  update,
} from 'firebase/database';
import { db } from './firebase';
import { DECK, getSavedName, label, saveName } from './deck';

type Meta = { hostId: string; createdAt: number; revealed: boolean; currentTicketId?: string };
type Participant = { name: string; online: boolean; joinedAt?: number };
type Ticket = { title: string; createdAt: number; estimate?: string };

/** Subscribe to a database path; returns undefined while loading, null if empty. */
function useValue<T>(path: string | null): T | null | undefined {
  const [state, setState] = useState<{ path: string | null; value: T | null | undefined }>({
    path,
    value: undefined,
  });
  useEffect(() => {
    if (!path) return;
    return onValue(
      ref(db, path),
      (snap) => setState({ path, value: snap.val() as T | null }),
      () => setState({ path, value: null }), // permission denied etc.
    );
  }, [path]);
  return path && state.path === path ? state.value : undefined;
}

export default function Room({ roomId, uid }: { roomId: string; uid: string }) {
  const base = `rooms/${roomId}`;
  const [name, setName] = useState(getSavedName);
  const [draftName, setDraftName] = useState(name);
  const [newTicket, setNewTicket] = useState('');
  const [copied, setCopied] = useState(false);

  const meta = useValue<Meta>(`${base}/meta`);
  const participants = useValue<Record<string, Participant>>(`${base}/participants`);
  const tickets = useValue<Record<string, Ticket>>(`${base}/tickets`);
  const tid = meta?.currentTicketId ?? null;
  const revealed = !!meta?.revealed;
  const voted = useValue<Record<string, true>>(tid ? `${base}/voted/${tid}` : null);
  const myVote = useValue<string>(tid ? `${base}/votes/${tid}/${uid}` : null);
  const allVotes = useValue<Record<string, string>>(tid && revealed ? `${base}/votes/${tid}` : null);

  const isHost = meta?.hostId === uid;
  const roomExists = !!meta;

  // Join the room and keep our online flag accurate.
  useEffect(() => {
    if (!name || !roomExists) return;
    const pRef = ref(db, `${base}/participants/${uid}`);
    const unsub = onValue(ref(db, '.info/connected'), async (snap) => {
      if (snap.val() !== true) return;
      try {
        const existing = await get(pRef);
        if (existing.exists()) await update(pRef, { name, online: true });
        else await set(pRef, { name, online: true, joinedAt: serverTimestamp() });
        // Register after the record exists: rules validate onDisconnect writes up front.
        await onDisconnect(pRef).update({ online: false });
      } catch (e) {
        console.error('Failed to join room', e);
      }
    });
    return () => {
      unsub();
      update(pRef, { online: false }).catch(() => {});
    };
  }, [name, roomExists, base, uid]);

  const ticketList = useMemo(
    () =>
      Object.entries(tickets ?? {})
        .map(([id, t]) => ({ id, ...t }))
        .sort((a, b) => a.createdAt - b.createdAt),
    [tickets],
  );
  const people = useMemo(
    () =>
      Object.entries(participants ?? {})
        .map(([id, p]) => ({ id, ...p }))
        .filter((p) => p.online || voted?.[p.id])
        .sort((a, b) => (a.joinedAt ?? 0) - (b.joinedAt ?? 0)),
    [participants, voted],
  );
  const current = ticketList.find((t) => t.id === tid);

  const stats = useMemo(() => {
    if (!allVotes) return null;
    const values = Object.values(allVotes);
    const nums = values.map(Number).filter((n) => !Number.isNaN(n));
    const counts = new Map<string, number>();
    values.forEach((v) => counts.set(v, (counts.get(v) ?? 0) + 1));
    let top: string | null = null;
    for (const v of DECK) {
      if ((counts.get(v) ?? 0) > 0 && (top === null || counts.get(v)! >= counts.get(top)!)) top = v;
    }
    return {
      count: values.length,
      avg: nums.length ? Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 10) / 10 : null,
      min: nums.length ? Math.min(...nums) : null,
      max: nums.length ? Math.max(...nums) : null,
      consensus: counts.size === 1 && values.length > 1,
      top,
    };
  }, [allVotes]);

  // ---------- actions ----------
  const run = (p: Promise<unknown>) => p.catch((e) => alert(e?.message ?? e));

  const vote = (v: string) => {
    if (!tid || revealed) return;
    const val = myVote === v ? null : v;
    run(
      update(ref(db, base), {
        [`votes/${tid}/${uid}`]: val,
        [`voted/${tid}/${uid}`]: val === null ? null : true,
      }),
    );
  };

  const addTicket = (e: React.FormEvent) => {
    e.preventDefault();
    const titles = newTicket.split('\n').map((s) => s.trim()).filter(Boolean);
    if (!titles.length) return;
    const updates: Record<string, unknown> = {};
    let first: string | null = null;
    titles.forEach((title, i) => {
      const key = push(ref(db, `${base}/tickets`)).key!;
      first ??= key;
      updates[`tickets/${key}`] = { title: title.slice(0, 200), createdAt: Date.now() + i };
    });
    if (!tid) {
      updates['meta/currentTicketId'] = first;
      updates['meta/revealed'] = false;
    }
    run(update(ref(db, base), updates).then(() => setNewTicket('')));
  };

  const selectTicket = (id: string) =>
    isHost && id !== tid && run(update(ref(db, `${base}/meta`), { currentTicketId: id, revealed: false }));

  const deleteTicket = (id: string) => {
    if (!confirm('Delete this ticket?')) return;
    run(
      update(ref(db, base), {
        [`tickets/${id}`]: null,
        [`votes/${id}`]: null,
        [`voted/${id}`]: null,
        ...(id === tid ? { 'meta/currentTicketId': null, 'meta/revealed': false } : {}),
      }),
    );
  };

  const reveal = () => run(update(ref(db, `${base}/meta`), { revealed: true }));

  const revote = () =>
    tid &&
    run(update(ref(db, base), { 'meta/revealed': false, [`votes/${tid}`]: null, [`voted/${tid}`]: null }));

  const saveEstimate = (v: string) => {
    if (!tid) return;
    const idx = ticketList.findIndex((t) => t.id === tid);
    const next = [...ticketList.slice(idx + 1), ...ticketList.slice(0, idx)].find((t) => !t.estimate);
    run(
      update(ref(db, base), {
        [`tickets/${tid}/estimate`]: v,
        ...(next ? { 'meta/currentTicketId': next.id, 'meta/revealed': false } : {}),
      }),
    );
  };

  const copyLink = () => {
    navigator.clipboard.writeText(location.href).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  const rename = () => {
    const n = prompt('Your name', name)?.trim().slice(0, 40);
    if (n) {
      saveName(n);
      setName(n);
    }
  };

  // ---------- render ----------
  if (meta === undefined) return <main className="center"><p className="muted">Loading room…</p></main>;
  if (meta === null)
    return (
      <main className="center">
        <div className="panel">
          <h1>Room not found</h1>
          <a href="/">Create a new room</a>
        </div>
      </main>
    );

  if (!name)
    return (
      <main className="center">
        <form
          className="panel"
          onSubmit={(e) => {
            e.preventDefault();
            const n = draftName.trim().slice(0, 40);
            if (n) {
              saveName(n);
              setName(n);
            }
          }}
        >
          <h1>🃏 Join room</h1>
          <label>
            Your name
            <input value={draftName} onChange={(e) => setDraftName(e.target.value)} maxLength={40} autoFocus required />
          </label>
          <button className="primary" disabled={!draftName.trim()}>Join</button>
        </form>
      </main>
    );

  const votedCount = Object.keys(voted ?? {}).length;

  return (
    <div className="room">
      <header>
        <a href="/" className="brand">🃏 Story Points Planning Online</a>
        <div className="row">
          <button onClick={copyLink}>{copied ? 'Copied!' : 'Copy invite link'}</button>
          <button className="link" onClick={rename} title="Change name">{name}{isHost && ' (host)'}</button>
        </div>
      </header>

      <aside className="tickets">
        <h2>Tickets</h2>
        {ticketList.length === 0 && <p className="muted small">{isHost ? 'Add a ticket to start.' : 'Waiting for the host to add tickets.'}</p>}
        <ul>
          {ticketList.map((t) => (
            <li key={t.id} className={t.id === tid ? 'active' : ''}>
              <button className="ticket" onClick={() => selectTicket(t.id)} disabled={!isHost}>
                <span>{t.title}</span>
                {t.estimate && <span className="badge">{label(t.estimate)}</span>}
              </button>
              {isHost && (
                <button className="link del" onClick={() => deleteTicket(t.id)} aria-label="Delete ticket">×</button>
              )}
            </li>
          ))}
        </ul>
        {isHost && (
          <form onSubmit={addTicket} className="add">
            <textarea
              value={newTicket}
              onChange={(e) => setNewTicket(e.target.value)}
              placeholder="New ticket (one per line)"
              rows={2}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  addTicket(e);
                }
              }}
            />
            <button disabled={!newTicket.trim()}>Add</button>
          </form>
        )}
      </aside>

      <main className="table">
        {current ? (
          <>
            <h2 className="current">{current.title}</h2>
            <p className="muted small">
              {revealed ? 'Votes revealed' : `${votedCount} of ${people.length} voted`}
            </p>

            <div className="players">
              {people.map((p) => {
                const hasVoted = !!voted?.[p.id];
                const v = allVotes?.[p.id];
                return (
                  <div key={p.id} className={`player ${p.online ? '' : 'offline'}`}>
                    <div className={`card ${revealed && v ? 'face' : hasVoted ? 'back' : 'empty'}`}>
                      {revealed ? (v ? label(v) : '–') : hasVoted ? '✓' : ''}
                    </div>
                    <span className="small">{p.name}{p.id === uid && ' (you)'}</span>
                  </div>
                );
              })}
            </div>

            {revealed && stats && (
              <div className="stats">
                {stats.consensus && <strong>🎉 Consensus!</strong>}
                {stats.avg !== null && <span>Average <b>{stats.avg}</b></span>}
                {stats.min !== null && stats.min !== stats.max && <span>Range <b>{stats.min}–{stats.max}</b></span>}
              </div>
            )}

            {isHost && (
              <div className="controls">
                {!revealed ? (
                  <button className="primary" onClick={reveal} disabled={votedCount === 0}>Reveal</button>
                ) : (
                  <>
                    <button onClick={revote}>Re-vote</button>
                    <span className="muted small">Save estimate:</span>
                    {DECK.filter((d) => d !== 'coffee').map((d) => (
                      <button
                        key={d}
                        className={`chip ${d === stats?.top ? 'suggested' : ''} ${d === current.estimate ? 'chosen' : ''}`}
                        onClick={() => saveEstimate(d)}
                      >
                        {d}
                      </button>
                    ))}
                  </>
                )}
              </div>
            )}

            <div className={`deck ${revealed ? 'locked' : ''}`}>
              {DECK.map((d) => (
                <button key={d} className={`card face ${myVote === d ? 'selected' : ''}`} onClick={() => vote(d)} disabled={revealed}>
                  {label(d)}
                </button>
              ))}
            </div>
          </>
        ) : (
          <p className="muted center-text">
            {isHost ? (ticketList.length ? 'Pick a ticket to estimate.' : 'Add a ticket to get started.') : 'Waiting for the host to pick a ticket…'}
          </p>
        )}
      </main>
    </div>
  );
}
