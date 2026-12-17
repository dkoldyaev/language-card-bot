import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BrowserRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import apiClient from '../../../shared/api/client';
import { I18nProvider } from '../../../shared/i18n/I18nContext';
import useStore from '../../../store/useStore';
import type { PresetItem } from '../../presets/types';
import Dashboard from './DashboardPage';

vi.mock('../../../shared/api/client');
const mockedApiClient = vi.mocked(apiClient);

function renderDashboard() {
  return render(
    <BrowserRouter>
      <I18nProvider>
        <Dashboard />
      </I18nProvider>
    </BrowserRouter>
  );
}

describe('DashboardPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    act(() => {
      useStore.getState().reset();
      useStore.setState({ token: 'mock-token' });
    });
    mockedApiClient.get.mockImplementation((url) => {
      if (url === '/dashboard/stats') {
        return Promise.resolve({
          data: {
            stats: {
              streak: 0,
              todayCount: 0,
              totalWords: 0,
              totalDefinitions: 0,
              totalAttempts: 0,
              accuracy: 0,
              mastery: { newWords: 0, learningWords: 0, masteredWords: 0 },
              needsAttention: [],
              weeklyActivity: [],
            },
          },
        });
      }
      return Promise.resolve({ data: {} });
    });
  });

  it('renders State 1 (empty dictionary) as one step: languages and a box for the first words', async () => {
    act(() => {
      useStore.setState({
        dictionary: [],
        dictionaries: [{ id: 1, name: 'English', targetLanguage: 'en', baseLanguage: 'ru', wordCount: 0, isActive: true }],
        activeDictionaryId: 1,
        dashboardStats: null,
      });
    });

    renderDashboard();

    expect(screen.getByRole('heading', { name: 'Which language are you learning?' })).toBeInTheDocument();
    // No ready sets for this language: the visitor's own words are the way in.
    expect(screen.queryByTestId('starter-presets')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Add your own words' })).toBeInTheDocument();
    expect(screen.getByTestId('first-words-targetLanguage')).toHaveValue('en');
    expect(screen.getByTestId('first-words-baseLanguage')).toHaveValue('ru');
    expect(screen.getByTestId('first-words-input')).toBeInTheDocument();
    // No quiz button to stare at while there is nothing to practise.
    expect(screen.queryByRole('button', { name: /Start a quiz/i })).not.toBeInTheDocument();

    await waitFor(() => {
      expect(mockedApiClient.get).toHaveBeenCalledWith('/dashboard/stats', expect.anything());
    });
  });

  it('offers the ready sets for the language being learnt first, then the visitor\'s own words', async () => {
    const preset = (id: number, title: string, forLanguage: string): PresetItem => ({
      id,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      title,
      for_language: forLanguage,
      type: 'word-definition',
      body: [{ word: 'apple', definitions: [{ text: 'a fruit', translations: {}, tags: [], levels: [] }] }],
    });
    act(() => {
      useStore.setState({
        dictionary: [],
        dictionaries: [{ id: 1, name: 'English', targetLanguage: 'en', baseLanguage: 'ru', wordCount: 0, isActive: true }],
        activeDictionaryId: 1,
        presets: [preset(1, 'Everyday English', 'en'), preset(2, 'Spanish basics', 'es'), { ...preset(3, 'Empty pack', 'en'), body: [] }],
      });
    });
    mockedApiClient.post.mockResolvedValue({ data: { wordsCount: 1, definitionsCount: 1 } });

    renderDashboard();

    const starter = screen.getByTestId('starter-presets');
    expect(starter).toHaveTextContent('Everyday English');
    expect(starter).not.toHaveTextContent('Spanish basics');
    expect(starter).not.toHaveTextContent('Empty pack');
    expect(screen.getByRole('heading', { name: 'Or add your own words' })).toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole('button', { name: /Add to Dictionary/i }));
    expect(mockedApiClient.post).toHaveBeenCalledWith('/preset/apply_preset', { presetId: 1, dictionaryId: 1 });
  });

  it('tells the learner when none of their words got a card, and asks for them again', async () => {
    act(() => {
      useStore.setState({
        dictionary: [
          { id: 1, text: 'aple', definitions: [], definitionsStatus: 'NOT_FOUND' },
          { id: 2, text: 'pear', definitions: [], definitionsStatus: 'FAILED' },
        ],
        dictionaries: [{ id: 1, name: 'English', targetLanguage: 'en', baseLanguage: 'ru', wordCount: 2, isActive: true }],
        activeDictionaryId: 1,
      });
    });
    mockedApiClient.post.mockResolvedValue({ data: { retriedCount: 2 } });

    renderDashboard();

    expect(screen.queryByTestId('dashboard-start-quiz')).not.toBeInTheDocument();
    expect(screen.getByTestId('cards-problem-notice')).toHaveTextContent('aple, pear');

    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));

    expect(mockedApiClient.post).toHaveBeenCalledWith('/add_word/retry', { wordIds: [1, 2] });
    // Asked again, the words are being prepared: back to waiting for the cards.
    expect(screen.getByTestId('dashboard-start-quiz')).toHaveTextContent('Preparing your cards…');
  });

  it('keeps waiting while some words are still being prepared', () => {
    act(() => {
      useStore.setState({
        dictionary: [
          { id: 1, text: 'aple', definitions: [], definitionsStatus: 'NOT_FOUND' },
          { id: 2, text: 'pear', definitions: [], definitionsStatus: 'PENDING' },
        ],
        dictionaries: [{ id: 1, name: 'English', targetLanguage: 'en', baseLanguage: 'ru', wordCount: 2, isActive: true }],
        activeDictionaryId: 1,
      });
    });

    renderDashboard();

    expect(screen.getByTestId('dashboard-start-quiz')).toHaveTextContent('Preparing your cards…');
    expect(screen.queryByTestId('cards-problem-notice')).not.toBeInTheDocument();
  });

  it('says the cards are being prepared while added words have no definitions yet', async () => {
    act(() => {
      useStore.setState({
        dictionary: [{ id: 1, text: 'serendipity', definitions: [] }],
        dictionaries: [{ id: 1, name: 'English', targetLanguage: 'en', baseLanguage: 'ru', wordCount: 1, isActive: true }],
        activeDictionaryId: 1,
        dashboardStats: null,
      });
    });

    renderDashboard();

    const startButton = screen.getByTestId('dashboard-start-quiz');
    expect(startButton).toBeDisabled();
    expect(startButton).toHaveTextContent('Preparing your cards…');

    act(() => {
      useStore.setState({
        dictionary: [{ id: 1, text: 'serendipity', definitions: [{ id: 10, text: 'A fortunate discovery', translation: null }] }],
      });
    });

    expect(screen.getByTestId('dashboard-start-quiz')).toBeEnabled();
    expect(screen.getByTestId('dashboard-start-quiz')).toHaveTextContent('Start a quiz');
    await waitFor(() => {
      expect(mockedApiClient.get).toHaveBeenCalledWith('/dashboard/stats', expect.anything());
    });
  });

  it('renders State 2 (Words added, no quizzes) with enabled quiz button and words preview', async () => {
    const stats = {
      streak: 0,
      todayCount: 0,
      totalWords: 1,
      totalDefinitions: 1,
      totalAttempts: 0,
      accuracy: 0,
      mastery: { newWords: 1, learningWords: 0, masteredWords: 0 },
      needsAttention: [],
      weeklyActivity: [],
    };

    mockedApiClient.get.mockImplementation((url) => {
      if (url === '/dashboard/stats') {
        return Promise.resolve({ data: { stats } });
      }
      return Promise.resolve({ data: {} });
    });

    act(() => {
      useStore.setState({
        dictionary: [
          {
            id: 1,
            text: 'serendipity',
            definitions: [{ id: 10, text: 'A fortunate discovery', translation: { id: 100, text: 'счастливая случайность' } }],
          },
        ],
        dictionaries: [{ id: 1, name: 'English', targetLanguage: 'en', baseLanguage: 'ru', wordCount: 1, isActive: true }],
        activeDictionaryId: 1,
        dashboardStats: stats,
      });
    });

    renderDashboard();

    const quizBtn = screen.getByRole('button', { name: /Start a quiz/i });
    expect(quizBtn).not.toBeDisabled();

    expect(screen.getByText('serendipity')).toBeInTheDocument();

    await waitFor(() => {
      expect(mockedApiClient.get).toHaveBeenCalledWith('/dashboard/stats', expect.anything());
    });
  });

  it('renders State 3 (Active quizzing user) with KPI bar, mastery, and needs attention', async () => {
    const stats = {
      streak: 5,
      todayCount: 12,
      totalWords: 1,
      totalDefinitions: 1,
      totalAttempts: 25,
      accuracy: 88,
      mastery: { newWords: 0, learningWords: 0, masteredWords: 1 },
      needsAttention: [
        {
          wordId: 1,
          text: 'ephemeral',
          definition: 'Lasting for a very short time',
          translation: 'эфемерный',
          errorCount: 3,
          successCount: 2,
          lastResult: 'INCORRECT' as const,
        },
      ],
      weeklyActivity: [
        { date: '2026-09-14', dayLabel: 'Пн', count: 12 },
        { date: '2026-09-13', dayLabel: 'Вс', count: 8 },
      ],
    };

    mockedApiClient.get.mockImplementation((url) => {
      if (url === '/dashboard/stats') {
        return Promise.resolve({ data: { stats } });
      }
      return Promise.resolve({ data: {} });
    });

    act(() => {
      useStore.setState({
        dictionary: [
          {
            id: 1,
            text: 'ephemeral',
            definitions: [{ id: 10, text: 'Lasting for a very short time', translation: { id: 100, text: 'эфемерный' } }],
          },
        ],
        dictionaries: [{ id: 1, name: 'English', targetLanguage: 'en', baseLanguage: 'ru', wordCount: 1, isActive: true }],
        activeDictionaryId: 1,
        dashboardStats: stats,
      });
    });

    renderDashboard();

    // Streak KPI
    expect(screen.getByText(/5 day streak/i)).toBeInTheDocument();

    // Needs attention item
    expect(screen.getByText(/Needs Attention/i)).toBeInTheDocument();
    expect(screen.getAllByText('ephemeral').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/эфемерный/i)).toBeInTheDocument();

    // Weekly activity chart
    expect(screen.getByText(/Weekly Rhythm/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(mockedApiClient.get).toHaveBeenCalledWith('/dashboard/stats', expect.anything());
    });
  });


  it('greets an anonymous visitor without showing the technical account name', () => {
    act(() => {
      useStore.setState({
        profile: { id: 42, username: 'anonymous-42', isAnonymous: true },
        dictionaries: [{ id: 1, name: 'English', targetLanguage: 'en', baseLanguage: 'ru', wordCount: 0, isActive: true }],
        activeDictionaryId: 1,
      });
    });

    renderDashboard();

    expect(screen.getByRole('heading', { level: 1, name: 'Welcome.' })).toBeInTheDocument();
    expect(screen.queryByText(/anonymous-42/)).not.toBeInTheDocument();
  });
});
