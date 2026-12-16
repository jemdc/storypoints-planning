import { useEffect, useMemo, useState } from 'react';
import {
  get,
  onDisconnect,
  onValue,
  push,
  ref,
  remove,
  serverTimestamp,
  set,
  update,
} from 'firebase/database';
import { db } from './firebase';
import { DECK, getSavedName, label, navigate, saveName } from './deck';
import {
  cleanName,
  computeStats,
  nextUnestimated,
  parseTicketTitles,
  sortTickets,
  visiblePeople,
  type Meta,
  type Participant,
  type Ticket,
} from './logic';

/** Card flip timing on reveal, in ms. */
const FLIP_DURATION = 500;
const FLIP_STAGGER = 120;
const FLIP_STAGGER_TOTAL = 1200;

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

  // Animate the reveal only for someone who saw this ticket's cards face down. Anyone who
  // opens the room after the reveal just sees the values, with no flip.
  const [hiddenSeenFor, setHiddenSeenFor] = useState<string | null>(null);
  if (tid && !revealed && hiddenSeenFor !== tid) setHiddenSeenFor(tid);
  const animateFlip = revealed && hiddenSeenFor === tid;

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
      // We mark ourselves offline here, so drop the queued disconnect write. Otherwise it
      // would recreate a stray participant record if the host has just ended the room.
      onDisconnect(pRef).cancel().catch(() => {});
      update(pRef, { online: false }).catch(() => {});
    };
  }, [name, roomExists, base, uid]);

  const ticketList = useMemo(() => sortTickets(tickets), [tickets]);
  const people = useMemo(() => visiblePeople(participants, voted), [participants, voted]);
  const current = ticketList.find((t) => t.id === tid);
  const stats = useMemo(() => computeStats(allVotes), [allVotes]);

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
    const titles = parseTicketTitles(newTicket);
    if (!titles.length) return;
    const updates: Record<string, unknown> = {};
    let first: string | null = null;
    titles.forEach((title, i) => {
      const key = push(ref(db, `${base}/tickets`)).key!;
      first ??= key;
      updates[`tickets/${key}`] = { title, createdAt: Date.now() + i };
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
    const next = nextUnestimated(ticketList, tid);
    run(
      update(ref(db, base), {
        [`tickets/${tid}/estimate`]: v,
        ...(next ? { 'meta/currentTicketId': next.id, 'meta/revealed': false } : {}),
      }),
    );
  };

  const endRoom = () => {
    if (!confirm('End this room for everyone? Its tickets, estimates and votes will be deleted.')) return;
    run(remove(ref(db, base)).then(() => navigate('/')));
  };

  const copyLink = () => {
    navigator.clipboard.writeText(location.href).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  const rename = () => {
    const n = cleanName(prompt('Your name', name));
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
          <p className="muted small">It may have ended, or expired 7 days after it was created.</p>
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
            const n = cleanName(draftName);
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

  // Cards flip once the revealed votes have loaded. Each card starts a little after the one
  // before it, and the whole stagger stays under FLIP_STAGGER_TOTAL however many people vote.
  const flipped = revealed && allVotes !== undefined;
  const flipCount = people.filter((p) => voted?.[p.id] || allVotes?.[p.id]).length;
  const flipStagger = Math.min(FLIP_STAGGER, FLIP_STAGGER_TOTAL / Math.max(flipCount - 1, 1));
  const flipsDone = Math.round(Math.max(flipCount - 1, 0) * flipStagger + FLIP_DURATION);
  let flipIndex = 0;

  return (
    <div className="room">
      <header>
        <a href="/" className="brand">🃏 Story Points Planning Online</a>
        <div className="row">
          <button onClick={copyLink}>{copied ? 'Copied!' : 'Copy invite link'}</button>
          <button className="link" onClick={rename} title="Change name">{name}{isHost && ' (host)'}</button>
          {isHost && <button className="link" onClick={endRoom}>End room</button>}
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

            <div className="players" style={{ '--flip-duration': `${FLIP_DURATION}ms` } as React.CSSProperties}>
              {people.map((p) => {
                const v = allVotes?.[p.id];
                const hasVoted = !!voted?.[p.id] || !!v;
                const delay = hasVoted ? flipIndex++ * flipStagger : 0;
                return (
                  <div key={p.id} className={`player ${p.online ? '' : 'offline'}`}>
                    {hasVoted ? (
                      <div
                        className={`card-flip ${flipped ? 'flipped' : ''} ${animateFlip ? 'animate' : ''}`}
                        style={{ '--flip-delay': `${delay}ms` } as React.CSSProperties}
                      >
                        <div className="card-inner">
                          <div className="card back" aria-hidden={flipped}>✓</div>
                          <div className="card face" aria-hidden={!flipped}>{flipped ? (v ? label(v) : '–') : ''}</div>
                        </div>
                      </div>
                    ) : (
                      <div className="card empty">{revealed ? '–' : ''}</div>
                    )}
                    <span className="small">{p.name}{p.id === uid && ' (you)'}</span>
                  </div>
                );
              })}
            </div>

            {revealed && stats && (
              <div
                className={`stats ${animateFlip ? 'animate' : ''}`}
                style={{ '--stats-delay': `${flipsDone}ms` } as React.CSSProperties}
              >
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
