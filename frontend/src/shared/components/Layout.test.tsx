import { act, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import useStore from '../../store/useStore';
import apiClient from '../api/client';
import Layout from './Layout';

vi.mock('../api/client', () => ({
  default: {
    get: vi.fn(() => Promise.resolve({ data: {} })),
    post: vi.fn(() => Promise.resolve({ data: {} })),
  },
}));

describe('Layout', () => {
  const renderLayout = async (initialEntry = '/en') => {
    let result!: ReturnType<typeof render>;
    await act(async () => {
      result = render(
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route path="/:locale/*" element={<Layout />} />
          </Routes>
        </MemoryRouter>
      );
    });
    return result;
  };

  beforeEach(() => {
    vi.mocked(apiClient.get).mockImplementation(() => Promise.resolve({ data: {} }));
    vi.mocked(apiClient.post).mockReset();
    vi.mocked(apiClient.post).mockResolvedValue({ data: {} });
    act(() => {
      useStore.setState({
        token: 'fake-token',
        dictionaries: [{ id: 1, name: 'Default', targetLanguage: 'en', baseLanguage: 'ru', wordCount: 0, isActive: true }],
        dictionary: [],
        profile: { id: 1, username: 'test_user', isAdmin: false, is_admin: false },
      });
    });
  });

  it('renders sidebar navigation links', async () => {
    await renderLayout();
    // Sidebar should render navigation items
    expect(screen.getByText('Dashboard')).toBeInTheDocument();
    expect(screen.getByText('Dictionary')).toBeInTheDocument();
    expect(screen.getByText('Quiz')).toBeInTheDocument();
    expect(screen.queryByText('Settings')).not.toBeInTheDocument();
  });

  it('does not redirect to /onboarding when unauthenticated with empty localStorage', async () => {
    localStorage.clear();
    act(() => {
      useStore.setState({
        token: null,
        dictionaries: [],
        dictionary: [],
        hasSeenOnboarding: false,
      });
    });
    await act(async () => {
      render(
        <MemoryRouter initialEntries={['/en']}>
          <Routes>
            <Route path="/:locale/*" element={<Layout />} />
            <Route path="/:locale/onboarding" element={<div>Onboarding Page Content</div>} />
          </Routes>
        </MemoryRouter>
      );
    });
    expect(screen.queryByText('Onboarding Page Content')).not.toBeInTheDocument();
    expect(screen.getByText('Dashboard')).toBeInTheDocument();
  });

  it('does not redirect to /onboarding when localStorage already has data', async () => {
    localStorage.setItem(
      'english-card-bot-storage',
      JSON.stringify({
        state: {
          token: null,
          hasSeenOnboarding: true,
          dictionaries: [],
        },
      })
    );
    act(() => {
      useStore.setState({
        token: null,
        dictionaries: [],
        dictionary: [],
        hasSeenOnboarding: true,
      });
    });
    await act(async () => {
      render(
        <MemoryRouter initialEntries={['/en']}>
          <Routes>
            <Route path="/:locale/*" element={<Layout />} />
            <Route path="/:locale/onboarding" element={<div>Onboarding Page Content</div>} />
          </Routes>
        </MemoryRouter>
      );
    });
    expect(screen.queryByText('Onboarding Page Content')).not.toBeInTheDocument();
    expect(screen.getByText('Dictionary')).toBeInTheDocument();
  });

  it('disables Quiz navigation when dictionary is empty', async () => {
    act(() => { useStore.setState({ dictionary: [] }); });
    await renderLayout();

    const quizButtons = screen.getAllByRole('button', { name: /Quiz/i });
    quizButtons.forEach((button) => {
      expect(button).toBeDisabled();
    });
  });

  it('enables Quiz navigation when dictionary has words', async () => {
    act(() => {
      useStore.setState({
        dictionary: [
          {
            id: 1,
            text: 'apple',
            definitions: [{ id: 1, text: 'A fruit', translation: null }],
          },
        ],
      });
    });
    await renderLayout();

    const quizLinks = screen.getAllByRole('link', { name: /Quiz/i });
    expect(quizLinks.length).toBeGreaterThan(0);
  });

  it('renders Presets link only for admin users', async () => {
    act(() => { useStore.setState({ profile: { id: 1, username: 'normal_user', isAdmin: false, is_admin: false } }); });
    const { unmount } = await renderLayout();
    expect(screen.queryByText('Presets')).not.toBeInTheDocument();
    unmount();

    act(() => { useStore.setState({ profile: { id: 1, username: 'admin_user', isAdmin: true, is_admin: true } }); });
    await renderLayout();
    expect(screen.getAllByText('Presets').length).toBeGreaterThan(0);
  });

  it('creates a first dictionary for a user who has none, without asking anything', async () => {
    const created = { id: 42, name: 'English (Russian)', targetLanguage: 'en', baseLanguage: 'ru', wordCount: 0, isActive: true };
    vi.mocked(apiClient.get).mockImplementation((url: string) =>
      Promise.resolve({ data: url === '/dictionaries' ? { dictionaries: [] } : {} })
    );
    vi.mocked(apiClient.post).mockResolvedValue({ data: { dictionary: created } });
    act(() => { useStore.setState({ dictionaries: [], activeDictionaryId: null }); });

    await renderLayout('/ru');

    await waitFor(() => expect(useStore.getState().activeDictionaryId).toBe(42));
    expect(vi.mocked(apiClient.post).mock.calls.filter(([url]) => url === '/dictionaries')).toHaveLength(1);
    expect(apiClient.post).toHaveBeenCalledWith('/dictionaries', { baseLanguage: 'ru', targetLanguage: 'en' });
    expect(useStore.getState().dictionaries).toEqual([created]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('does not create a dictionary when the user already has one', async () => {
    vi.mocked(apiClient.get).mockImplementation((url: string) =>
      Promise.resolve({
        data: url === '/dictionaries'
          ? { dictionaries: [{ id: 1, name: 'Default', targetLanguage: 'en', baseLanguage: 'ru', wordCount: 0, isActive: true }] }
          : {},
      })
    );

    await renderLayout();

    await waitFor(() => expect(apiClient.get).toHaveBeenCalledWith('/dictionaries'));
    expect(apiClient.post).not.toHaveBeenCalledWith('/dictionaries', expect.anything());
  });
});
