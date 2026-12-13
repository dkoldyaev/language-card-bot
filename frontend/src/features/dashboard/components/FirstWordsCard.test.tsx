import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import apiClient from '../../../shared/api/client';
import useStore, { type DictionaryItem } from '../../../store/useStore';
import FirstWordsCard from './FirstWordsCard';

vi.mock('../../../shared/api/client', () => ({ default: { post: vi.fn(), patch: vi.fn() } }));
const post = vi.mocked(apiClient.post);
const patch = vi.mocked(apiClient.patch);

const dictionary: DictionaryItem = {
  id: 3,
  name: 'EN (RU)',
  targetLanguage: 'en',
  baseLanguage: 'ru',
  wordCount: 0,
  isActive: true,
};

function renderCard(onWordsAdded = vi.fn()) {
  const Card = () => {
    const current = useStore((state) => state.dictionaries.find((d) => d.id === dictionary.id));
    return current ? <FirstWordsCard dictionary={current} onWordsAdded={onWordsAdded} /> : null;
  };
  render(
    <MemoryRouter initialEntries={['/en']}>
      <Routes>
        <Route path="/:locale" element={<Card />} />
        <Route path="/:locale/login" element={<div>Login page</div>} />
      </Routes>
    </MemoryRouter>
  );
  return onWordsAdded;
}

async function chooseLanguage(testId: string, optionName: string) {
  const user = userEvent.setup();
  const select = screen.getByTestId(testId).parentElement as HTMLElement;
  await user.click(within(select).getByRole('combobox'));
  await user.click(await screen.findByRole('option', { name: optionName }));
}

describe('FirstWordsCard', () => {
  beforeEach(() => {
    post.mockReset();
    patch.mockReset();
    useStore.setState({ dictionaries: [dictionary], activeDictionaryId: dictionary.id });
  });

  it('adds every line as a word and clears the box', async () => {
    const user = userEvent.setup();
    post.mockResolvedValue({ data: { addedCount: 2, duplicateCount: 0, limitedCount: 0 } });
    const onWordsAdded = renderCard();

    await user.type(screen.getByTestId('first-words-input'), 'apple\n\nbanana');
    await user.click(screen.getByTestId('first-words-submit'));

    expect(post).toHaveBeenCalledWith('/add_word/batch', { words: ['apple', 'banana'], dictionaryId: 3 });
    expect(await screen.findByTestId('add-words-feedback')).toHaveTextContent('Added: 2.');
    expect(screen.getByTestId('first-words-input')).toHaveValue('');
    expect(onWordsAdded).toHaveBeenCalledTimes(1);
  });

  it('keeps the words and links to sign-in when the free limit is used up', async () => {
    const user = userEvent.setup();
    post.mockRejectedValue({ isAxiosError: true, response: { status: 429, data: { code: 'WORD_QUOTA_EXCEEDED' } } });
    const onWordsAdded = renderCard();

    await user.type(screen.getByTestId('first-words-input'), 'apple');
    await user.click(screen.getByTestId('first-words-submit'));

    const feedback = await screen.findByTestId('add-words-feedback');
    expect(feedback).toHaveTextContent("You have used today's free words.");
    expect(screen.getByTestId('first-words-input')).toHaveValue('apple');
    expect(onWordsAdded).not.toHaveBeenCalled();

    await user.click(within(feedback).getByRole('link', { name: 'Sign in' }));
    expect(screen.getByText('Login page')).toBeInTheDocument();
  });

  it('changes the language being learnt in place', async () => {
    patch.mockResolvedValue({ data: { dictionary: { ...dictionary, targetLanguage: 'es', name: 'ES (RU)' } } });
    renderCard();

    await chooseLanguage('first-words-targetLanguage', 'Spanish (ES)');

    expect(patch).toHaveBeenCalledWith('/dictionaries/3', { targetLanguage: 'es' });
    await waitFor(() => expect(screen.getByTestId('first-words-targetLanguage')).toHaveValue('es'));
    expect(useStore.getState().dictionaries[0]).toMatchObject({ targetLanguage: 'es', name: 'ES (RU)' });
  });

  it('swaps the pair when the native language is picked as the one to learn', async () => {
    patch.mockResolvedValue({ data: { dictionary: { ...dictionary, targetLanguage: 'ru', baseLanguage: 'en' } } });
    renderCard();

    await chooseLanguage('first-words-targetLanguage', 'Russian (RU)');

    expect(patch).toHaveBeenCalledWith('/dictionaries/3', { targetLanguage: 'ru', baseLanguage: 'en' });
  });

  it('keeps the old languages and says so when the change fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    patch.mockRejectedValue(new Error('Network Error'));
    renderCard();

    await chooseLanguage('first-words-baseLanguage', 'German (DE)');

    expect(await screen.findByText('Could not change the language. Please try again.')).toBeInTheDocument();
    expect(screen.getByTestId('first-words-baseLanguage')).toHaveValue('ru');
  });
});
