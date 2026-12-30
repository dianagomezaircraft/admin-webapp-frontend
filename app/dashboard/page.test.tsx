// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const airlines = vi.fn();
const users = vi.fn();
const chapters = vi.fn();
vi.mock('@/lib/airlines', () => ({ airlinesService: { getAll: airlines } }));
vi.mock('@/lib/users', () => ({ usersService: { getAll: users } }));
vi.mock('@/lib/chapters', () => ({ chaptersService: { getAll: chapters } }));

const { default: DashboardPage } = await import('./page');

const DENIED = 'You do not have permission to perform this action';
const airline = { id: 'al1', name: 'Test Air', code: 'TA', active: true, _count: { users: 1, manualChapters: 2 } };

beforeEach(() => {
  airlines.mockReset().mockResolvedValue([airline]);
  users.mockReset().mockResolvedValue([]);
  chapters.mockReset().mockResolvedValue([]);
});
afterEach(cleanup);

describe('dashboard permissions', () => {
  it('shows what an airline user may see and hides the forbidden user data', async () => {
    users.mockRejectedValue(new Error(DENIED));
    render(<DashboardPage />);
    await screen.findByText('Recent Airlines');
    expect(screen.queryByText(DENIED)).toBeNull();
    expect(screen.queryByText('Active Users')).toBeNull();
    expect(screen.queryByText(/User Access Log/)).toBeNull();
    expect(screen.queryByText('Add User')).toBeNull();
  });

  it('forbidden airlines hide the airline data but keep the rest', async () => {
    airlines.mockRejectedValue(new Error(DENIED));
    render(<DashboardPage />);
    await screen.findByText(/User Access Log/);
    expect(screen.queryByText('Recent Airlines')).toBeNull();
    expect(screen.queryByText('Total Airlines')).toBeNull();
    expect(screen.queryByText('Add Airline')).toBeNull();
  });

  it('any other failure still shows the error with Retry', async () => {
    users.mockRejectedValue(new Error('Failed to fetch users'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<DashboardPage />);
    await screen.findByText('Failed to fetch users');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });
});
