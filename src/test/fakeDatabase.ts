/**
 * Minimal in-memory stand-in for `firebase/database`, used by component tests.
 * Reads come from `fakeDb.data`; writes are recorded in `fakeDb.calls` (and not applied).
 * `fakeDb.change` edits the data and notifies subscribers, like another client writing.
 */
import { vi } from 'vitest';

type Ref = { path: string };
type Snap = { val: () => unknown; exists: () => boolean };

export const fakeDb = {
  data: {} as Record<string, unknown>,
  calls: [] as { op: string; path: string; value: unknown }[],
  keyCounter: 0,
  listeners: new Set<{ path: string; cb: (s: Snap) => void }>(),
  reset(data: Record<string, unknown> = {}) {
    this.data = data;
    this.calls = [];
    this.keyCounter = 0;
    this.listeners.clear();
  },
  /** Edits the data in place, then calls every live onValue subscriber with its new value. */
  change(edit: (data: Record<string, unknown>) => void) {
    edit(this.data);
    for (const l of [...this.listeners]) l.cb(snap(l.path));
  },
};

function getAt(path: string): unknown {
  let node: unknown = fakeDb.data;
  for (const part of path.split('/').filter(Boolean)) {
    if (node === null || typeof node !== 'object') return null;
    node = (node as Record<string, unknown>)[part];
  }
  return node ?? null;
}

const snap = (path: string): Snap => ({ val: () => getAt(path), exists: () => getAt(path) !== null });

export const module = {
  ref: (_db: unknown, path = '') => ({ path }) as Ref,
  onValue: vi.fn((r: Ref, cb: (s: Snap) => void) => {
    const listener = { path: r.path, cb };
    fakeDb.listeners.add(listener);
    cb(snap(r.path));
    return () => fakeDb.listeners.delete(listener);
  }),
  get: vi.fn(async (r: Ref) => snap(r.path)),
  set: vi.fn(async (r: Ref, value: unknown) => {
    fakeDb.calls.push({ op: 'set', path: r.path, value });
  }),
  update: vi.fn(async (r: Ref, value: unknown) => {
    fakeDb.calls.push({ op: 'update', path: r.path, value });
  }),
  remove: vi.fn(async (r: Ref) => {
    fakeDb.calls.push({ op: 'remove', path: r.path, value: null });
  }),
  push: vi.fn((r: Ref) => ({ key: `k${++fakeDb.keyCounter}`, path: r.path })),
  onDisconnect: vi.fn(() => ({ update: async () => {}, cancel: async () => {} })),
  serverTimestamp: () => ({ '.sv': 'timestamp' }),
};

/** The last write of the given kind, for assertions. */
export const lastCall = (op = 'update') => [...fakeDb.calls].reverse().find((c) => c.op === op);
