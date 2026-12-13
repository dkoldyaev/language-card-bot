import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import apiClient from '../../../shared/api/client';
import useStore from '../../../store/useStore';
import AddWordForm from './AddWordForm';

describe('AddWordForm', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useStore.setState({
      token: 'mock-token',
      dictionaries: [
        { id: 1, name: 'English Deck', targetLanguage: 'en', baseLanguage: 'ru', wordCount: 0, isActive: true },
        { id: 2, name: 'Spanish Deck', targetLanguage: 'es', baseLanguage: 'ru', wordCount: 0, isActive: false },
      ],
      activeDictionaryId: 1,
    });
  });

  it('displays the targeted dictionary and language', () => {
    render(
      <MemoryRouter>
        <AddWordForm />
      </MemoryRouter>
    );

    expect(screen.getByText('Add words to English Deck')).toBeInTheDocument();
    expect(screen.getByText(/Target language: EN/i)).toBeInTheDocument();
  });

  it('submits words with the target dictionaryId when authenticated', async () => {
    const user = userEvent.setup();
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: { addedCount: 2, duplicateCount: 0, limitedCount: 0 } });

    render(
      <MemoryRouter>
        <AddWordForm />
      </MemoryRouter>
    );

    const input = screen.getByLabelText(/Words to add/i);
    await user.type(input, 'hola\nadios');

    const submitBtn = screen.getByRole('button', { name: /Submit Words/i });
    await user.click(submitBtn);

    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(postSpy).toHaveBeenCalledWith('/add_word/batch', {
      words: ['hola', 'adios'],
      dictionaryId: 1,
    });
    expect(await screen.findByTestId('add-words-feedback')).toHaveTextContent('Added: 2.');
    expect(screen.getByLabelText(/Words to add/i)).toHaveValue('');
  });

  it('keeps the words and suggests signing in when the free daily limit is used up', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient, 'post').mockRejectedValue({
      isAxiosError: true,
      response: { status: 429, data: { error: 'Daily word limit reached', code: 'WORD_QUOTA_EXCEEDED' } },
    });

    render(
      <MemoryRouter>
        <AddWordForm />
      </MemoryRouter>
    );

    await user.type(screen.getByLabelText(/Words to add/i), 'hola');
    await user.click(screen.getByRole('button', { name: /Submit Words/i }));

    expect(await screen.findByTestId('add-words-feedback')).toHaveTextContent("You have used today's free words.");
    expect(screen.getByRole('link', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByLabelText(/Words to add/i)).toHaveValue('hola');
  });
});
