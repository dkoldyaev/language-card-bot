import { configure, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import apiClient from '../shared/api/client';
import useStore, { type DictionaryItem } from '../store/useStore';
import App from './App';

// Every page here is a lazy chunk; its first load can take longer than the default 1 s under a
// busy test run, which made these tests fail now and then.
configure({ asyncUtilTimeout: 5000 });

describe('App Routing', () => {
  beforeEach(() => {
    window.history.pushState({}, '', '/');
    vi.spyOn(apiClient, 'get').mockResolvedValue({ data: [] });
    vi.spyOn(apiClient, 'post').mockResolvedValue({ data: {} });
    useStore.setState({ token: 'dummy_token', profile: { id: 1, username: 'testuser' } });
  });

  it('renders Dashboard page on default route', async () => {
    render(<App />);
    expect(await screen.findByText(/Welcome/i, {}, { timeout: 5000 })).toBeInTheDocument();
    await waitFor(() => {
      expect(apiClient.get).toHaveBeenCalled();
    });
  });

  it('renders the dictionary selected by its canonical URL', async () => {
    window.history.pushState({}, '', '/en/dictionary/7');
    useStore.setState({
      dictionaries: [{ id: 7, name: 'Spanish deck', targetLanguage: 'es', baseLanguage: 'en', wordCount: 1, isActive: true }],
      activeDictionaryId: 7,
      dictionary: [{ id: 101, text: 'hola', definitions: [] }],
    });

    render(<App />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Spanish deck' })).toBeInTheDocument();
    expect(screen.getByText('hola')).toBeInTheDocument();
  });

  it('does not open a dictionary-creation page for /dictionary/new', async () => {
    window.history.pushState({}, '', '/en/dictionary/new');

    render(<App />);

    await waitFor(() => {
      expect(window.location.pathname).toBe('/en');
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it.each([
    ['/en/quiz', '/en/quiz/7'],
    ['/en/dictionary', '/en/dictionary/7'],
  ])('redirects %s without an id to the active dictionary', async (from, to) => {
    window.history.pushState({}, '', from);
    useStore.setState({
      dictionaries: [{ id: 7, name: 'Spanish deck', targetLanguage: 'es', baseLanguage: 'en', wordCount: 0, isActive: true }],
      activeDictionaryId: 7,
    });

    render(<App />);

    await waitFor(() => {
      expect(window.location.pathname).toBe(to);
    });
  });

  it('redirects a section without an id to the dashboard when there is no dictionary', async () => {
    window.history.pushState({}, '', '/en/quiz');
    useStore.setState({ dictionaries: [], activeDictionaryId: null });

    render(<App />);

    await waitFor(() => {
      expect(window.location.pathname).toBe('/en');
    });
  });

  it('redirects an unknown page to the dashboard of the same locale', async () => {
    window.history.pushState({}, '', '/ru/no-such-page');

    render(<App />);

    await waitFor(() => {
      expect(window.location.pathname).toBe('/ru');
    });
  });

  it('shows a retry screen instead of a blank page when the session cannot start', async () => {
    vi.spyOn(apiClient, 'post').mockRejectedValue(new Error('Network Error'));

    render(<App />);

    expect(await screen.findByRole('alert')).toHaveTextContent('We could not open your session');
    expect(screen.getByTestId('app-start-retry')).toBeInTheDocument();
  });

  it('keeps non-admins away from presets without losing the locale', async () => {
    window.history.pushState({}, '', '/de/presets');

    render(<App />);

    await waitFor(() => {
      expect(window.location.pathname).toBe('/de');
    });
  });

  it.each([
    ['/en/dictionary/999', '/en/dictionary/7'],
    ['/en/quiz/999', '/en/quiz/7'],
    ['/en/dictionary/abc', '/en/dictionary/7'],
  ])('replaces %s, a dictionary the user does not have, with the active one', async (from, to) => {
    const spanish: DictionaryItem = { id: 7, name: 'Spanish deck', targetLanguage: 'es', baseLanguage: 'en', wordCount: 0, isActive: true };
    vi.spyOn(apiClient, 'get').mockImplementation((url: string) =>
      Promise.resolve({ data: url === '/dictionaries' ? { dictionaries: [spanish] } : {} })
    );
    vi.spyOn(apiClient, 'post').mockResolvedValue({ data: { token: 'dummy_token', mercureToken: 'm' } });
    window.history.pushState({}, '', from);
    useStore.setState({ dictionaries: [spanish], activeDictionaryId: 7 });

    render(<App />);

    await waitFor(() => expect(window.location.pathname).toBe(to));
  });

  it('opens a dictionary from a shared link even before the cached list knows it', async () => {
    const known: DictionaryItem = { id: 7, name: 'Spanish deck', targetLanguage: 'es', baseLanguage: 'en', wordCount: 0, isActive: true };
    const fresh: DictionaryItem = { id: 8, name: 'French deck', targetLanguage: 'fr', baseLanguage: 'en', wordCount: 0, isActive: false };
    vi.spyOn(apiClient, 'get').mockImplementation((url: string) =>
      Promise.resolve({ data: url === '/dictionaries' ? { dictionaries: [known, fresh] } : {} })
    );
    vi.spyOn(apiClient, 'post').mockResolvedValue({ data: { token: 'dummy_token', mercureToken: 'm' } });
    window.history.pushState({}, '', '/en/dictionary/8');
    useStore.setState({ dictionaries: [known], activeDictionaryId: 7 });

    render(<App />);

    expect(await screen.findByRole('heading', { level: 1, name: 'French deck' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/en/dictionary/8');
  });
});
