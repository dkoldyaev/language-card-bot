import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import useStore from '../../../store/useStore';
import WordList from './WordList';

vi.mock('../../../shared/components/StatusChip', () => ({
  default: () => <div data-testid="status-chip" />,
}));

vi.mock('../../../shared/lib/analytics', () => ({
  trackEvent: vi.fn(),
}));

describe('WordList Search and Select All', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useStore.setState({
      dictionary: [
        { id: 1, text: 'apple', definitions: [] },
        { id: 2, text: 'apricot', definitions: [] },
        { id: 3, text: 'banana', definitions: [] },
      ],
    });
  });

  it('selects only filtered words when "All" checkbox is checked', async () => {
    const user = userEvent.setup();
    render(<WordList loading={false} />);

    // Initially all 3 words are shown
    expect(screen.getByText('apple')).toBeInTheDocument();
    expect(screen.getByText('apricot')).toBeInTheDocument();
    expect(screen.getByText('banana')).toBeInTheDocument();

    // Type "ap" into Search words input
    const searchInput = screen.getByPlaceholderText('Search words...');
    await user.type(searchInput, 'ap');

    // Only "apple" and "apricot" should remain visible in list
    expect(screen.getByText('apple')).toBeInTheDocument();
    expect(screen.getByText('apricot')).toBeInTheDocument();
    expect(screen.queryByText('banana')).not.toBeInTheDocument();

    // Check "All"
    const allCheckbox = screen.getByRole('checkbox', { name: 'All' });
    await user.click(allCheckbox);

    // Delete button should show (2) selected words, not all 3
    expect(screen.getByRole('button', { name: /Delete \(2\)/i })).toBeInTheDocument();

    // Clear the search
    await user.clear(searchInput);

    // "banana" is visible again, but should not be selected
    expect(screen.getByText('banana')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Delete \(2\)/i })).toBeInTheDocument();

    // The "All" checkbox is indeterminate because 2 of 3 words are selected
    expect(allCheckbox).toHaveAttribute('data-indeterminate', 'true');
    expect(allCheckbox).not.toBeChecked();

    // Filter "banana" and check "All"
    await user.type(searchInput, 'banana');
    expect(allCheckbox).not.toBeChecked();
    await user.click(allCheckbox);

    // Now all 3 words are selected
    expect(screen.getByRole('button', { name: /Delete \(3\)/i })).toBeInTheDocument();

    // Uncheck "All" while filtered by "banana"
    await user.click(allCheckbox);

    // Only banana is deselected, 2 words ("apple", "apricot") remain selected
    expect(screen.getByRole('button', { name: /Delete \(2\)/i })).toBeInTheDocument();
  });

  it('renders mini chips for presets on words and definitions', async () => {
    useStore.setState({
      dictionary: [
        {
          id: 10,
          text: 'hola',
          presets: [{ id: 101, title: 'Spanish A1' }],
          definitions: [
            {
              id: 201,
              text: 'an informal greeting',
              translation: { id: 301, text: 'привет' },
              presets: [{ id: 101, title: 'Spanish A1' }],
            },
          ],
        },
      ],
    });

    render(<WordList loading={false} />);

    // Word preset chip
    const wordPresetChip = screen.getByTestId('word-preset-chip-101');
    expect(wordPresetChip).toBeInTheDocument();
    expect(wordPresetChip).toHaveTextContent('Spanish A1');

    // Definition preset chip: definitions are rendered when the word is opened
    await userEvent.click(screen.getByTestId('word-card-summary'));
    const defPresetChip = screen.getByTestId('def-preset-chip-101');
    expect(defPresetChip).toBeInTheDocument();
    expect(defPresetChip).toHaveTextContent('Spanish A1');
  });

  it('shows definition pictures to users with card images until they turn them off', async () => {
    const image = {
      id: 501,
      url: 'https://example.com/apple.jpg',
      source: 'pixabay',
      hosted: false,
      authorName: 'Author',
      authorUrl: null,
      pageUrl: 'https://example.com/page',
      providerName: 'Pixabay',
      providerUrl: 'https://pixabay.com',
      license: null,
    };
    useStore.setState({
      profile: { id: 1, username: 'u', features: { multipleDictionaries: false, cardImages: true } },
      showDictionaryImages: true,
      dictionary: [{ id: 10, text: 'apple', definitions: [{ id: 201, text: 'a round fruit', translation: null, images: [image] }] }],
    });
    const user = userEvent.setup();
    render(<WordList loading={false} />);
    await user.click(screen.getByTestId('word-card-summary'));
    expect(screen.getByRole('button', { name: 'a round fruit' })).toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: 'Show pictures' }));
    expect(screen.queryByRole('button', { name: 'a round fruit' })).not.toBeInTheDocument();
    expect(useStore.getState().showDictionaryImages).toBe(false);
  });

  it('has no picture switch for users without card images', () => {
    useStore.setState({
      profile: { id: 1, username: 'u', features: { multipleDictionaries: false, cardImages: false } },
    });
    render(<WordList loading={false} />);
    expect(screen.queryByRole('checkbox', { name: 'Show pictures' })).not.toBeInTheDocument();
  });
});
