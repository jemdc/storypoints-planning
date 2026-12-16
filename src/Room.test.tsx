import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb, lastCall } from './test/fakeDatabase';
import Room from './Room';

vi.mock('./firebase', () => ({ db: {} }));
vi.mock('firebase/database', async () => (await import('./test/fakeDatabase')).module);

const ROOM = 'abc23xyz';
const BASE = `rooms/${ROOM}`;

/** Seeds the fake database with a room: host "host", guest "guest", two tickets. */
function seedRoom({ revealed = false, votes = {}, voted = {} as Record<string, true>, current = 't1' } = {}) {
  fakeDb.reset({
    '.info': { connected: false },
    rooms: {
      [ROOM]: {
        meta: { hostId: 'host', createdAt: 1, revealed, ...(current ? { currentTicketId: current } : {}) },
        participants: {
          host: { name: 'Hana', online: true, joinedAt: 1 },
          guest: { name: 'Gus', online: true, joinedAt: 2 },
        },
        tickets: {
          t1: { title: 'Login page', createdAt: 1 },
          t2: { title: 'Password reset', createdAt: 2 },
        },
        voted: { t1: voted },
        votes: { t1: votes },
      },
    },
  });
}

const renderAs = (uid: string, name = uid === 'host' ? 'Hana' : 'Gus') => {
  localStorage.setItem('spp-name', name);
  return render(<Room roomId={ROOM} uid={uid} />);
};

beforeEach(() => seedRoom());

describe('Room: entering', () => {
  it('says so when the room does not exist', () => {
    fakeDb.reset({});
    renderAs('guest');
    expect(screen.getByRole('heading', { name: 'Room not found' })).toBeInTheDocument();
  });

  it('asks for a name before joining', async () => {
    render(<Room roomId={ROOM} uid="guest" />);
    expect(screen.getByRole('heading', { name: /Join room/ })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Your name'), 'Gus');
    await userEvent.click(screen.getByRole('button', { name: 'Join' }));
    expect(screen.getByRole('heading', { name: 'Login page' })).toBeInTheDocument();
    expect(localStorage.getItem('spp-name')).toBe('Gus');
  });

  it('shows the current ticket and everyone at the table', () => {
    const { container } = renderAs('guest');
    expect(screen.getByRole('heading', { name: 'Login page' })).toBeInTheDocument();
    const players = container.querySelector('.players') as HTMLElement;
    expect(players).toHaveTextContent('Hana');
    expect(players).toHaveTextContent('Gus (you)');
  });
});

describe('Room: host and guest controls', () => {
  it('gives the host ticket and reveal controls', () => {
    renderAs('host');
    expect(screen.getByText(/\(host\)/)).toBeInTheDocument();
    expect(screen.getByPlaceholderText('New ticket (one per line)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reveal' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Delete ticket' })).toHaveLength(2);
  });

  it('does not give guests any host controls', () => {
    renderAs('guest');
    expect(screen.queryByRole('button', { name: 'End room' })).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText('New ticket (one per line)')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reveal' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete ticket' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Password reset/ })).toBeDisabled();
  });

  it('keeps Reveal disabled until someone votes', () => {
    renderAs('host');
    expect(screen.getByRole('button', { name: 'Reveal' })).toBeDisabled();
  });

  it('tells guests to wait when no ticket is picked', () => {
    seedRoom({ current: '' });
    renderAs('guest');
    expect(screen.getByText(/Waiting for the host to pick a ticket/)).toBeInTheDocument();
  });
});

describe('Room: voting', () => {
  it('shows who has voted without showing their votes', () => {
    seedRoom({ voted: { host: true } });
    const { container } = renderAs('guest');
    expect(screen.getByText('1 of 2 voted')).toBeInTheDocument();
    const cards = container.querySelectorAll('.players .card');
    expect(cards[0]).toHaveTextContent('✓');
    expect(cards[1]).toHaveTextContent('');
  });

  it('records a vote and the matching "voted" flag together', async () => {
    renderAs('guest');
    await userEvent.click(screen.getByRole('button', { name: '5' }));
    expect(lastCall()).toEqual({
      op: 'update',
      path: BASE,
      value: { 'votes/t1/guest': '5', 'voted/t1/guest': true },
    });
  });

  it('takes a vote back when the same card is clicked again', async () => {
    seedRoom({ votes: { guest: '5' }, voted: { guest: true } });
    renderAs('guest');
    expect(screen.getByRole('button', { name: '5' })).toHaveClass('selected');
    await userEvent.click(screen.getByRole('button', { name: '5' }));
    expect(lastCall()?.value).toEqual({ 'votes/t1/guest': null, 'voted/t1/guest': null });
  });

  it('shows coffee as an emoji card', () => {
    renderAs('guest');
    expect(screen.getByRole('button', { name: '☕' })).toBeInTheDocument();
  });

  it('lets the host reveal once someone has voted', async () => {
    seedRoom({ voted: { guest: true } });
    renderAs('host');
    await userEvent.click(screen.getByRole('button', { name: 'Reveal' }));
    expect(lastCall()).toEqual({ op: 'update', path: `${BASE}/meta`, value: { revealed: true } });
  });
});

describe('Room: after the reveal', () => {
  beforeEach(() => seedRoom({ revealed: true, votes: { host: '5', guest: '8' }, voted: { host: true, guest: true } }));

  it('shows everyone’s cards and the summary', () => {
    const { container } = renderAs('guest');
    const cards = container.querySelectorAll('.players .card');
    expect([...cards].map((c) => c.textContent)).toEqual(['5', '8']);
    expect(screen.getByText('Votes revealed')).toBeInTheDocument();
    expect(screen.getByText('Average').parentElement).toHaveTextContent('Average 6.5');
    expect(screen.getByText('Range').parentElement).toHaveTextContent('Range 5–8');
  });

  it('locks the deck', () => {
    const { container } = renderAs('guest');
    for (const card of within(container.querySelector('.deck') as HTMLElement).getAllByRole('button')) {
      expect(card).toBeDisabled();
    }
  });

  it('celebrates consensus', () => {
    seedRoom({ revealed: true, votes: { host: '5', guest: '5' }, voted: { host: true, guest: true } });
    renderAs('guest');
    expect(screen.getByText(/Consensus/)).toBeInTheDocument();
  });

  it('suggests the most common vote to the host', () => {
    const { container } = renderAs('host');
    const controls = within(container.querySelector('.controls') as HTMLElement);
    expect(controls.getByRole('button', { name: '8' })).toHaveClass('suggested');
    expect(controls.getByRole('button', { name: '5' })).not.toHaveClass('suggested');
  });

  it('saves the estimate and moves on to the next ticket', async () => {
    const { container } = renderAs('host');
    await userEvent.click(within(container.querySelector('.controls') as HTMLElement).getByRole('button', { name: '8' }));
    expect(lastCall()?.value).toEqual({
      'tickets/t1/estimate': '8',
      'meta/currentTicketId': 't2',
      'meta/revealed': false,
    });
  });

  it('clears the votes for a re-vote', async () => {
    renderAs('host');
    await userEvent.click(screen.getByRole('button', { name: 'Re-vote' }));
    expect(lastCall()?.value).toEqual({ 'meta/revealed': false, 'votes/t1': null, 'voted/t1': null });
  });
});

describe('Room: managing tickets', () => {
  it('adds several tickets at once, one per line', async () => {
    renderAs('host');
    const box = screen.getByPlaceholderText('New ticket (one per line)');
    await userEvent.type(box, 'Signup form{Shift>}{Enter}{/Shift}  {Shift>}{Enter}{/Shift}Billing page');
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    const value = lastCall()?.value as Record<string, { title: string }>;
    expect(Object.values(value).map((t) => t.title)).toEqual(['Signup form', 'Billing page']);
    expect(Object.keys(value)).toEqual(['tickets/k1', 'tickets/k2']);
  });

  it('starts voting on the first new ticket when none is picked', async () => {
    seedRoom({ current: '' });
    renderAs('host');
    await userEvent.type(screen.getByPlaceholderText('New ticket (one per line)'), 'Signup form{Enter}');
    expect(lastCall()?.value).toMatchObject({ 'meta/currentTicketId': 'k1', 'meta/revealed': false });
  });

  it('lets the host switch tickets', async () => {
    renderAs('host');
    await userEvent.click(screen.getByRole('button', { name: /Password reset/ }));
    expect(lastCall()).toEqual({
      op: 'update',
      path: `${BASE}/meta`,
      value: { currentTicketId: 't2', revealed: false },
    });
  });

  it('deletes a ticket and its votes after confirming', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderAs('host');
    await userEvent.click(screen.getAllByRole('button', { name: 'Delete ticket' })[1]);
    expect(lastCall()?.value).toEqual({ 'tickets/t2': null, 'votes/t2': null, 'voted/t2': null });
  });

  it('clears the current ticket when it is deleted', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderAs('host');
    await userEvent.click(screen.getAllByRole('button', { name: 'Delete ticket' })[0]);
    expect(lastCall()?.value).toMatchObject({ 'meta/currentTicketId': null, 'meta/revealed': false });
  });

  it('does nothing if the delete is cancelled', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderAs('host');
    await userEvent.click(screen.getAllByRole('button', { name: 'Delete ticket' })[0]);
    expect(fakeDb.calls).toEqual([]);
  });

  it('lets the host end the room after confirming', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderAs('host');
    await userEvent.click(screen.getByRole('button', { name: 'End room' }));
    expect(lastCall('remove')).toEqual({ op: 'remove', path: BASE, value: null });
  });

  it('keeps the room if ending it is cancelled', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderAs('host');
    await userEvent.click(screen.getByRole('button', { name: 'End room' }));
    expect(fakeDb.calls).toEqual([]);
  });

  it('shows saved estimates in the ticket list', () => {
    seedRoom();
    (fakeDb.data.rooms as Record<string, { tickets: Record<string, { estimate?: string }> }>)[ROOM].tickets.t2.estimate = '13';
    renderAs('guest');
    expect(screen.getByRole('button', { name: /Password reset/ })).toHaveTextContent('13');
  });
});
