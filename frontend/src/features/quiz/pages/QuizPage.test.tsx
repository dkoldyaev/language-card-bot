import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import apiClient from '../../../shared/api/client';
import useStore from '../../../store/useStore';
import Quiz from './QuizPage';

describe('Quiz', () => {
  const renderQuiz = () => render(
    <MemoryRouter initialEntries={['/en/quiz/1']}>
      <Routes>
        <Route path="/:locale/quiz/:dictId" element={<Quiz />} />
      </Routes>
    </MemoryRouter>
  );

  beforeEach(() => {
    vi.restoreAllMocks();
    useStore.setState({
      activeDictionaryId: 1,
      dictionaries: [],
      profile: null,
      quizCard: null,
      quizEvaluation: null,
      quizTranslation: null,
      quizVariants: null,
      isDictionaryLoading: false,
      dictionary: [
        {
          id: 1,
          text: 'apple',
          definitions: [{ id: 1, text: 'A fruit', translation: null }],
        },
      ],
    });
  });

  it('renders locked/empty state when dictionary is empty', () => {
    useStore.setState({ dictionary: [], quizCard: null });
    renderQuiz();

    expect(screen.getByText('Quiz is locked')).toBeInTheDocument();
    expect(screen.getByText('Your dictionary is empty')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Go to Dictionary/i })).toBeInTheDocument();
  });

  it('automatically starts quiz and displays loading state when no card is set', () => {
    vi.spyOn(apiClient, 'post').mockResolvedValue({});

    renderQuiz();

    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(apiClient.post).toHaveBeenCalledWith('/quiz/start', { dictionaryId: 1 });
  });

  const credited = {
    source: 'unsplash',
    hosted: false,
    authorName: 'Annie Spratt',
    authorUrl: 'https://unsplash.com/@anniespratt?utm_source=language_cards&utm_medium=referral',
    pageUrl: 'https://unsplash.com/photos/apple?utm_source=language_cards&utm_medium=referral',
    providerName: 'Unsplash',
    providerUrl: 'https://unsplash.com/?utm_source=language_cards&utm_medium=referral',
    license: null,
  };

  it('renders the image with the credit Unsplash requires: photographer and Unsplash, both linked', () => {
    useStore.setState({
      quizCard: {
        wordId: 1,
        definition: {
          id: 1,
          text: 'A fruit',
          translation: null,
          images: [{ id: 10, url: 'https://images.site.com/apple.jpg', ...credited }],
        },
      },
    });

    renderQuiz();

    const img = screen.getByRole('img', { name: 'A fruit' });
    expect(img).toHaveAttribute('src', 'https://images.site.com/apple.jpg');
    const credit = screen.getByTestId('image-credit');
    expect(credit).toHaveTextContent('Photo by Annie Spratt on Unsplash');
    expect(within(credit).getByRole('link', { name: 'Annie Spratt' })).toHaveAttribute('href', credited.authorUrl);
    expect(within(credit).getByRole('link', { name: 'Unsplash' })).toHaveAttribute('href', credited.providerUrl);
    expect(within(credit).getByRole('link', { name: 'Photo' })).toHaveAttribute('href', credited.pageUrl);
  });

  it('shows a picture that may not be hotlinked from the backend copy, with its licence-free Pixabay credit', () => {
    useStore.setState({
      quizCard: {
        wordId: 1,
        definition: {
          id: 1,
          text: 'A fruit',
          translation: null,
          images: [
            {
              ...credited,
              id: 11,
              url: 'https://pixabay.com/get/expired_640.jpg',
              source: 'pixabay',
              hosted: true,
              authorName: 'pixel2013',
              authorUrl: 'https://pixabay.com/users/pixel2013-2364555/',
              pageUrl: 'https://pixabay.com/photos/apple-1/',
              providerName: 'Pixabay',
              providerUrl: 'https://pixabay.com/',
            },
          ],
        },
      },
    });

    renderQuiz();

    expect(screen.getByRole('img', { name: 'A fruit' })).toHaveAttribute('src', `${import.meta.env.VITE_API_BASE_URL}/image/11/file`);
    expect(screen.getByTestId('image-credit')).toHaveTextContent('Photo by pixel2013 on Pixabay');
  });

  it('renders card when quizCard is set', () => {
    useStore.setState({
      quizCard: {
        wordId: 1,
        definition: { id: 1, text: 'A fruit', translation: null }
      }
    });

    renderQuiz();
    
    expect(screen.getByText('Quiz')).toBeInTheDocument();
    expect(screen.getByText('A fruit')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /Your answer/i })).toBeInTheDocument();
  });

  it('submits suggestion and clears input', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient, 'post').mockResolvedValue({});

    useStore.setState({
      quizCard: {
        wordId: 1,
        definition: { id: 1, text: 'A fruit', translation: null }
      }
    });

    renderQuiz();
    
    const input = screen.getByRole('textbox', { name: /Your answer/i });
    await user.type(input, 'apple');

    const submitBtn = screen.getByRole('button', { name: /Submit/i });
    await user.click(submitBtn);

    expect(apiClient.post).toHaveBeenCalledWith('/quiz/answer', { suggestion: 'apple', dictionaryId: 1 });
    
    await waitFor(() => {
      expect(input).toHaveValue('');
    });
  });

  it('displays evaluation result when quizEvaluation is set', () => {
    useStore.setState({
      quizCard: {
        wordId: 1,
        definition: { id: 1, text: 'A fruit', translation: null }
      },
      quizEvaluation: {
        result: 'SUCCESS',
        suggestion: 'apple'
      }
    });

    renderQuiz();
    
    expect(screen.getByText('apple')).toBeInTheDocument();
    expect(screen.getByText('Success! 🎉')).toBeInTheDocument();
  });

  it('handles translation request and display', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient, 'post').mockResolvedValue({});

    useStore.setState({
      quizCard: { wordId: 1, definition: { id: 1, text: 'A fruit', translation: null } },
      quizTranslation: 'Фрукт'
    });

    const { unmount } = renderQuiz();
    
    expect(screen.getByText('Translation: Фрукт')).toBeInTheDocument();
    
    const translateBtn = screen.getByRole('button', { name: /Translate definition/i });
    expect(translateBtn).toBeDisabled();

    // Now test without translation
    unmount();
    useStore.setState({ quizTranslation: null });
    renderQuiz();

    const activeTranslateBtn = screen.getByRole('button', { name: /Translate definition/i });
    expect(activeTranslateBtn).not.toBeDisabled();
    await user.click(activeTranslateBtn);
    expect(apiClient.post).toHaveBeenCalledWith('/quiz/translate_definition', { dictionaryId: 1 });
  });

  it('handles next definition request', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient, 'post').mockResolvedValue({});

    useStore.setState({
      quizCard: { wordId: 1, definition: { id: 1, text: 'A fruit', translation: null } }
    });

    renderQuiz();
    
    const nextDefBtn = screen.getByRole('button', { name: /Another definition/i });
    await user.click(nextDefBtn);
    expect(apiClient.post).toHaveBeenCalledWith('/quiz/next_definition', { dictionaryId: 1 });
  });

  it('handles variants request and display', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient, 'post').mockResolvedValue({});

    useStore.setState({
      quizCard: { wordId: 1, definition: { id: 1, text: 'A fruit', translation: null } },
      quizVariants: ['pear', 'banana', 'orange']
    });

    renderQuiz();
    
    expect(screen.getByText('pear')).toBeInTheDocument();
    expect(screen.getByText('banana')).toBeInTheDocument();
    
    const variantBtn = screen.getByRole('button', { name: 'pear' });
    await user.click(variantBtn);
    
    expect(apiClient.post).toHaveBeenCalledWith('/quiz/answer', { suggestion: 'pear', dictionaryId: 1 });
  });

  it('handles next card request', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient, 'post').mockResolvedValue({});

    useStore.setState({
      quizCard: { wordId: 1, definition: { id: 1, text: 'A fruit', translation: null } }
    });

    renderQuiz();
    
    const nextCardBtn = screen.getByRole('button', { name: /Next card/i });
    await user.click(nextCardBtn);
    expect(apiClient.post).toHaveBeenCalledWith('/quiz/next_card', { dictionaryId: 1 });
  });
});
