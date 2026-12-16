import { DECK } from './deck';

export type Meta = { hostId: string; createdAt: number; revealed: boolean; currentTicketId?: string };
export type Participant = { name: string; online: boolean; joinedAt?: number };
export type Ticket = { title: string; createdAt: number; estimate?: string };

export const MAX_NAME = 40;
export const MAX_TITLE = 200;

const ROOM_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';

/** Random 8-character room ID with no look-alike characters (l, o, 0, 1). */
export function newRoomId(randomBytes: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))) {
  return Array.from(randomBytes(8), (b) => ROOM_ALPHABET[b % ROOM_ALPHABET.length]).join('');
}

/** Extracts the room ID from a path like `/r/abc123`, or null for any other path. */
export function roomFromPath(pathname: string): string | null {
  return pathname.match(/^\/r\/([a-z0-9]+)\/?$/)?.[1] ?? null;
}

/** Trims a display name and caps its length; returns '' if nothing is left. */
export function cleanName(raw: string | null | undefined): string {
  return (raw ?? '').trim().slice(0, MAX_NAME);
}

/** Splits pasted text into ticket titles: one per non-empty line, trimmed and capped. */
export function parseTicketTitles(text: string): string[] {
  return text
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => s.slice(0, MAX_TITLE));
}

/** Tickets as a list in the order they were added. */
export function sortTickets(tickets: Record<string, Ticket> | null | undefined) {
  return Object.entries(tickets ?? {})
    .map(([id, t]) => ({ id, ...t }))
    .sort((a, b) => a.createdAt - b.createdAt);
}

/** People to show at the table: anyone online, plus offline people who already voted. */
export function visiblePeople(
  participants: Record<string, Participant> | null | undefined,
  voted: Record<string, true> | null | undefined,
) {
  return Object.entries(participants ?? {})
    .map(([id, p]) => ({ id, ...p }))
    .filter((p) => p.online || voted?.[p.id])
    .sort((a, b) => (a.joinedAt ?? 0) - (b.joinedAt ?? 0));
}

/**
 * The next ticket without an estimate after `currentId`, wrapping around to the start.
 * Returns undefined when every other ticket already has an estimate.
 */
export function nextUnestimated<T extends { id: string; estimate?: string }>(list: T[], currentId: string) {
  const idx = list.findIndex((t) => t.id === currentId);
  return [...list.slice(idx + 1), ...list.slice(0, Math.max(idx, 0))].find(
    (t) => t.id !== currentId && !t.estimate,
  );
}

export type VoteStats = {
  count: number;
  avg: number | null;
  min: number | null;
  max: number | null;
  consensus: boolean;
  /** Most common numeric vote; ties go to the higher card. Null when nobody picked a number. */
  top: string | null;
};

/** Summary of revealed votes. Non-numeric cards (? and coffee) count as votes but not in the maths. */
export function computeStats(votes: Record<string, string> | null | undefined): VoteStats | null {
  if (!votes) return null;
  const values = Object.values(votes);
  const nums = values.map(Number).filter((n) => !Number.isNaN(n));
  const counts = new Map<string, number>();
  values.forEach((v) => counts.set(v, (counts.get(v) ?? 0) + 1));
  let top: string | null = null;
  for (const v of DECK) {
    if (Number.isNaN(Number(v))) continue; // ? and coffee are never a suggested estimate
    if ((counts.get(v) ?? 0) > 0 && (top === null || counts.get(v)! >= counts.get(top)!)) top = v;
  }
  return {
    count: values.length,
    avg: nums.length ? Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 10) / 10 : null,
    min: nums.length ? Math.min(...nums) : null,
    max: nums.length ? Math.max(...nums) : null,
    // Everyone picked the same number; agreeing on ? or coffee is not an estimate.
    consensus: counts.size === 1 && values.length > 1 && nums.length === values.length,
    top,
  };
}
