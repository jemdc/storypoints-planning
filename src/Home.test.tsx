import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb, lastCall } from './test/fakeDatabase';
import Home from './Home';

vi.mock('./firebase', () => ({ db: {} }));
vi.mock('firebase/database', async () => (await import('./test/fakeDatabase')).module);

describe('Home', () => {
  beforeEach(() => {
    fakeDb.reset();
    history.replaceState(null, '', '/');
  });

  it('needs a name before creating a room', async () => {
    render(<Home uid="host-1" />);
    const button = screen.getByRole('button', { name: 'Create room' });
    expect(button).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Your name'), '   ');
    expect(button).toBeDisabled();
  });

  it('fills in a previously saved name', () => {
    localStorage.setItem('spp-name', 'Ana');
    render(<Home uid="host-1" />);
    expect(screen.getByLabelText('Your name')).toHaveValue('Ana');
  });

  it('creates a room owned by the current user and opens it', async () => {
    render(<Home uid="host-1" />);
    await userEvent.type(screen.getByLabelText('Your name'), '  Ana ');
    await userEvent.click(screen.getByRole('button', { name: 'Create room' }));

    const call = lastCall('set')!;
    const id = call.path.match(/^rooms\/([a-z0-9]{8})\/meta$/)?.[1];
    expect(id).toBeTruthy();
    expect(call.value).toMatchObject({ hostId: 'host-1', revealed: false });
    expect(location.pathname).toBe(`/r/${id}`);
    expect(localStorage.getItem('spp-name')).toBe('Ana');
  });

  it('shows the error if the room cannot be created', async () => {
    const { module } = await import('./test/fakeDatabase');
    module.set.mockRejectedValueOnce(new Error('PERMISSION_DENIED: Permission denied'));
    render(<Home uid="host-1" />);
    await userEvent.type(screen.getByLabelText('Your name'), 'Ana');
    await userEvent.click(screen.getByRole('button', { name: 'Create room' }));

    expect(await screen.findByText(/PERMISSION_DENIED/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create room' })).toBeEnabled();
    expect(location.pathname).toBe('/');
  });
});
