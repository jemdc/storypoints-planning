import { describe, expect, it } from 'vitest';
import {
  MAX_NAME,
  MAX_TITLE,
  cleanName,
  computeStats,
  newRoomId,
  nextUnestimated,
  parseTicketTitles,
  roomFromPath,
  sortTickets,
  visiblePeople,
} from './logic';

describe('newRoomId', () => {
  it('makes 8 characters from the room alphabet', () => {
    for (let i = 0; i < 50; i++) expect(newRoomId()).toMatch(/^[a-km-np-z2-9]{8}$/);
  });

  it('never uses look-alike characters', () => {
    const all = Array.from({ length: 256 }, (_, i) => i);
    const id = newRoomId(() => new Uint8Array(all)); // every byte value once
    expect(id).not.toMatch(/[lo01]/);
  });

  it('maps random bytes onto the alphabet', () => {
    expect(newRoomId(() => new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]))).toBe('abcdefgh');
    expect(newRoomId(() => new Uint8Array(8).fill(32))).toBe('aaaaaaaa'); // wraps at alphabet length
  });

  it('works with the room path pattern', () => {
    const id = newRoomId();
    expect(roomFromPath(`/r/${id}`)).toBe(id);
  });
});

describe('roomFromPath', () => {
  it.each([
    ['/r/abc23xyz', 'abc23xyz'],
    ['/r/abc23xyz/', 'abc23xyz'],
  ])('reads the room ID from %s', (path, id) => {
    expect(roomFromPath(path)).toBe(id);
  });

  it.each(['/', '', '/r/', '/r/ABC', '/r/abc/extra', '/room/abc', '/r/abc-def', 'r/abc'])(
    'returns null for %j',
    (path) => {
      expect(roomFromPath(path)).toBeNull();
    },
  );
});

describe('cleanName', () => {
  it('trims whitespace', () => {
    expect(cleanName('  Ana  ')).toBe('Ana');
  });

  it(`caps names at ${MAX_NAME} characters`, () => {
    expect(cleanName('x'.repeat(60))).toHaveLength(MAX_NAME);
  });

  it.each([null, undefined, '', '   '])('returns an empty string for %j', (raw) => {
    expect(cleanName(raw)).toBe('');
  });
});

describe('parseTicketTitles', () => {
  it('makes one ticket per non-empty line', () => {
    expect(parseTicketTitles('Login page\n\n  Password reset  \n')).toEqual(['Login page', 'Password reset']);
  });

  it('handles Windows line endings', () => {
    expect(parseTicketTitles('A\r\nB')).toEqual(['A', 'B']);
  });

  it('returns nothing for blank input', () => {
    expect(parseTicketTitles('  \n \n')).toEqual([]);
  });

  it(`caps titles at ${MAX_TITLE} characters`, () => {
    expect(parseTicketTitles('y'.repeat(250))[0]).toHaveLength(MAX_TITLE);
  });
});

describe('sortTickets', () => {
  it('lists tickets oldest first, with their IDs', () => {
    const list = sortTickets({
      b: { title: 'Second', createdAt: 2 },
      a: { title: 'First', createdAt: 1, estimate: '5' },
    });
    expect(list).toEqual([
      { id: 'a', title: 'First', createdAt: 1, estimate: '5' },
      { id: 'b', title: 'Second', createdAt: 2 },
    ]);
  });

  it('handles a room with no tickets', () => {
    expect(sortTickets(null)).toEqual([]);
    expect(sortTickets(undefined)).toEqual([]);
  });
});

describe('visiblePeople', () => {
  const participants = {
    u3: { name: 'Cy', online: true, joinedAt: 30 },
    u1: { name: 'Ana', online: true, joinedAt: 10 },
    u2: { name: 'Bo', online: false, joinedAt: 20 },
  };

  it('shows online people in the order they joined', () => {
    expect(visiblePeople(participants, null).map((p) => p.name)).toEqual(['Ana', 'Cy']);
  });

  it('keeps offline people who already voted', () => {
    expect(visiblePeople(participants, { u2: true }).map((p) => p.name)).toEqual(['Ana', 'Bo', 'Cy']);
  });

  it('puts people without a join time first', () => {
    const list = visiblePeople({ a: { name: 'Late', online: true, joinedAt: 5 }, b: { name: 'Unknown', online: true } }, null);
    expect(list.map((p) => p.name)).toEqual(['Unknown', 'Late']);
  });

  it('handles an empty room', () => {
    expect(visiblePeople(null, null)).toEqual([]);
  });
});

describe('nextUnestimated', () => {
  const list = [
    { id: 't1', estimate: '3' },
    { id: 't2' },
    { id: 't3', estimate: '5' },
    { id: 't4' },
  ];

  it('picks the next ticket without an estimate', () => {
    expect(nextUnestimated(list, 't2')?.id).toBe('t4');
  });

  it('wraps around to the start of the list', () => {
    expect(nextUnestimated(list, 't4')?.id).toBe('t2');
  });

  it('never returns the current ticket', () => {
    expect(nextUnestimated([{ id: 'only' }], 'only')).toBeUndefined();
  });

  it('returns undefined when everything else is estimated', () => {
    expect(nextUnestimated([{ id: 'a', estimate: '1' }, { id: 'b' }], 'b')).toBeUndefined();
  });

  it('still finds a ticket if the current one was deleted', () => {
    expect(nextUnestimated(list, 'gone')?.id).toBe('t2');
  });
});

describe('computeStats', () => {
  it('returns null before the reveal', () => {
    expect(computeStats(null)).toBeNull();
    expect(computeStats(undefined)).toBeNull();
  });

  it('works out the average, range and most common vote', () => {
    expect(computeStats({ a: '3', b: '5', c: '5', d: '8' })).toEqual({
      count: 4,
      avg: 5.3,
      min: 3,
      max: 8,
      consensus: false,
      top: '5',
    });
  });

  it('rounds the average to one decimal place', () => {
    expect(computeStats({ a: '1', b: '2', c: '2' })?.avg).toBe(1.7);
  });

  it('breaks ties toward the higher card', () => {
    expect(computeStats({ a: '3', b: '8' })?.top).toBe('8');
    expect(computeStats({ a: '13', b: '2', c: '13', d: '2' })?.top).toBe('13');
  });

  it('counts ? and coffee as votes but leaves them out of the maths', () => {
    const stats = computeStats({ a: '?', b: 'coffee', c: '5' });
    expect(stats).toMatchObject({ count: 3, avg: 5, min: 5, max: 5 });
  });

  it('has no numbers when nobody picked a number', () => {
    expect(computeStats({ a: '?', b: 'coffee' })).toMatchObject({ avg: null, min: null, max: null, top: null });
  });

  it('never suggests ? or coffee, even when they are the most common vote', () => {
    expect(computeStats({ a: '?', b: '3' })?.top).toBe('3');
    expect(computeStats({ a: '?', b: '?', c: 'coffee', d: '5' })?.top).toBe('5');
    expect(computeStats({ a: 'coffee', b: 'coffee', c: '8' })?.top).toBe('8');
  });

  it('calls it consensus when two or more people agree', () => {
    expect(computeStats({ a: '5', b: '5', c: '5' })?.consensus).toBe(true);
    expect(computeStats({ a: '5' })?.consensus).toBe(false);
    expect(computeStats({ a: '5', b: '8' })?.consensus).toBe(false);
  });

  it('does not call it consensus when everyone picked ? or coffee', () => {
    expect(computeStats({ a: '?', b: '?' })?.consensus).toBe(false);
    expect(computeStats({ a: 'coffee', b: 'coffee' })?.consensus).toBe(false);
  });

  it('handles 0 as a real vote', () => {
    expect(computeStats({ a: '0', b: '0' })).toMatchObject({ avg: 0, min: 0, max: 0, top: '0', consensus: true });
  });

  it('handles an empty set of votes', () => {
    expect(computeStats({})).toEqual({ count: 0, avg: null, min: null, max: null, consensus: false, top: null });
  });
});
