/**
 * Tests for database.rules.json, run against the Firebase emulator:
 *   npm run test:rules
 * These rules are the app's whole security model, so every rule change should come with a test here.
 */
import { readFileSync } from 'node:fs';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

const ROOM = 'abc23xyz';
const BASE = `rooms/${ROOM}`;
const DAY = 24 * 60 * 60 * 1000;
const SERVER_TIME = { '.sv': 'timestamp' };

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-storypoints',
    database: { rules: readFileSync('database.rules.json', 'utf8') },
  });
});

afterAll(() => env.cleanup());

/** Seeds a room as an admin: host "host", guest "guest", tickets t1 (current) and t2. */
async function seed({ revealed = false, ageDays = 0, votes = {} as Record<string, string> } = {}) {
  await env.clearDatabase();
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.database().ref(BASE).set({
      meta: { hostId: 'host', createdAt: Date.now() - ageDays * DAY, revealed, currentTicketId: 't1' },
      participants: {
        host: { name: 'Hana', online: true, joinedAt: 1 },
        guest: { name: 'Gus', online: true, joinedAt: 2 },
      },
      tickets: { t1: { title: 'Login page', createdAt: 1 }, t2: { title: 'Password reset', createdAt: 2 } },
      votes: { t1: votes },
      voted: { t1: Object.fromEntries(Object.keys(votes).map((uid) => [uid, true])) },
    });
  });
}

const as = (uid: string) => env.authenticatedContext(uid).database();
const vote = (uid: string, value: string | null, tid = 't1') =>
  as(uid).ref(BASE).update({ [`votes/${tid}/${uid}`]: value, [`voted/${tid}/${uid}`]: value === null ? null : true });

describe('creating a room', () => {
  beforeEach(() => env.clearDatabase());

  it('lets you create a room you host', async () => {
    await assertSucceeds(as('host').ref(`${BASE}/meta`).set({ hostId: 'host', createdAt: SERVER_TIME, revealed: false }));
  });

  it('refuses a room hosted by someone else', async () => {
    await assertFails(as('host').ref(`${BASE}/meta`).set({ hostId: 'guest', createdAt: SERVER_TIME, revealed: false }));
  });

  it('refuses a made-up creation time', async () => {
    await assertFails(as('host').ref(`${BASE}/meta`).set({ hostId: 'host', createdAt: 1, revealed: false }));
  });

  it('refuses signed-out visitors', async () => {
    const anon = env.unauthenticatedContext().database();
    await assertFails(anon.ref(`${BASE}/meta`).set({ hostId: 'host', createdAt: SERVER_TIME, revealed: false }));
  });
});

describe('the host role', () => {
  beforeEach(() => seed());

  it('cannot be taken over', async () => {
    await assertFails(as('guest').ref(`${BASE}/meta/hostId`).set('guest'));
    await assertFails(as('guest').ref(`${BASE}/meta/revealed`).set(true));
  });

  it('cannot be handed to someone else', async () => {
    await assertFails(as('host').ref(`${BASE}/meta/hostId`).set('guest'));
  });

  it('lets only the host end the room', async () => {
    await assertFails(as('guest').ref(BASE).remove());
    await assertSucceeds(as('host').ref(BASE).remove());
  });
});

describe('joining', () => {
  beforeEach(() => seed());

  it('lets you join with a name', async () => {
    await assertSucceeds(as('newbie').ref(`${BASE}/participants/newbie`).set({ name: 'Nia', online: true, joinedAt: SERVER_TIME }));
  });

  it('refuses a blank name or a name over 40 characters', async () => {
    await assertFails(as('newbie').ref(`${BASE}/participants/newbie`).set({ name: '   ', online: true }));
    await assertFails(as('newbie').ref(`${BASE}/participants/newbie`).set({ name: 'x'.repeat(41), online: true }));
  });

  it('refuses writing as someone else', async () => {
    await assertFails(as('guest').ref(`${BASE}/participants/host`).update({ name: 'Not Hana' }));
  });

  it('refuses a made-up join time', async () => {
    await assertFails(as('newbie').ref(`${BASE}/participants/newbie`).set({ name: 'Nia', online: true, joinedAt: 0 }));
  });

  it('refuses rooms that do not exist', async () => {
    await assertFails(as('newbie').ref('rooms/nope/participants/newbie').set({ name: 'Nia', online: true }));
  });
});

describe('tickets', () => {
  beforeEach(() => seed());

  it('can be added and estimated only by the host', async () => {
    await assertSucceeds(as('host').ref(`${BASE}/tickets/t3`).set({ title: 'Billing', createdAt: 3 }));
    await assertFails(as('guest').ref(`${BASE}/tickets/t4`).set({ title: 'Billing', createdAt: 3 }));
    await assertSucceeds(as('host').ref(`${BASE}/tickets/t1/estimate`).set('5'));
    await assertFails(as('guest').ref(`${BASE}/tickets/t1/estimate`).set('5'));
  });

  it('only take estimates from the deck', async () => {
    await assertFails(as('host').ref(`${BASE}/tickets/t1/estimate`).set('coffee'));
    await assertFails(as('host').ref(`${BASE}/tickets/t1/estimate`).set('4'));
  });

  it('need a title', async () => {
    await assertFails(as('host').ref(`${BASE}/tickets/t3`).set({ title: ' ', createdAt: 3 }));
  });
});

describe('voting', () => {
  beforeEach(() => seed({ votes: { host: '8', guest: '3' } }));

  it('lets a participant vote and take the vote back', async () => {
    await assertSucceeds(vote('guest', '5'));
    await assertSucceeds(vote('guest', null));
  });

  it('keeps votes secret before the reveal', async () => {
    await assertFails(as('guest').ref(`${BASE}/votes/t1`).get());
    await assertFails(as('guest').ref(`${BASE}/votes/t1/host`).get());
    await assertSucceeds(as('host').ref(`${BASE}/votes/t1/host`).get());
  });

  it('needs the vote and its check mark written together', async () => {
    await seed({ votes: { host: '8' } }); // guest has not voted yet
    await assertFails(as('guest').ref(`${BASE}/votes/t1/guest`).set('5'));
    await assertFails(as('guest').ref(`${BASE}/voted/t1/guest`).set(true));
  });

  it('cannot remove the check mark and keep the vote', async () => {
    await assertFails(as('guest').ref(`${BASE}/voted/t1/guest`).remove());
  });

  it('refuses cards that are not in the deck', async () => {
    await assertFails(vote('guest', '4'));
  });

  it('refuses votes on a ticket that is not current', async () => {
    await assertFails(vote('guest', '5', 't2'));
  });

  it('refuses people who have not joined', async () => {
    await assertFails(vote('stranger', '5'));
  });
});

describe('after the reveal', () => {
  beforeEach(() => seed({ revealed: true, votes: { host: '8', guest: '5' } }));

  it('shows everyone the votes', async () => {
    await assertSucceeds(as('guest').ref(`${BASE}/votes/t1`).get());
  });

  it('locks the votes', async () => {
    await assertFails(vote('guest', '13'));
  });

  it('lets only the host clear the votes for a re-vote', async () => {
    await assertFails(as('guest').ref(BASE).update({ 'meta/revealed': false, 'votes/t1': null, 'voted/t1': null }));
    await assertSucceeds(as('host').ref(BASE).update({ 'meta/revealed': false, 'votes/t1': null, 'voted/t1': null }));
  });
});

describe('expired rooms', () => {
  beforeEach(() => seed({ ageDays: 31 }));

  it('can no longer be read', async () => {
    await assertFails(as('guest').ref(`${BASE}/meta`).get());
    await assertFails(as('guest').ref(`${BASE}/tickets`).get());
    await assertFails(as('guest').ref(`${BASE}/participants`).get());
  });

  it('can no longer be joined or changed', async () => {
    await assertFails(as('newbie').ref(`${BASE}/participants/newbie`).set({ name: 'Nia', online: true }));
    await assertFails(as('host').ref(`${BASE}/tickets/t3`).set({ title: 'Billing', createdAt: 3 }));
    await assertFails(as('host').ref(`${BASE}/meta/revealed`).set(true));
  });

  it('can still be deleted by the host', async () => {
    await assertSucceeds(as('host').ref(BASE).remove());
  });
});

describe('a room 29 days old', () => {
  beforeEach(() => seed({ ageDays: 29 }));

  it('still works', async () => {
    await assertSucceeds(as('guest').ref(`${BASE}/meta`).get());
    await assertSucceeds(vote('guest', '5'));
  });
});
