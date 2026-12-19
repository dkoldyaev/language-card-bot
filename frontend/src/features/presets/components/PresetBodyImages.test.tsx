import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import apiClient from '../../../shared/api/client';
import PresetBodyImages from './PresetBodyImages';

const image = (id: number) => ({
  id,
  url: `https://example.com/${id}.jpg`,
  source: 'pixabay',
  hosted: false,
  authorName: 'Author',
  authorUrl: null,
  pageUrl: `https://example.com/page/${id}`,
  providerName: 'Pixabay',
  providerUrl: 'https://pixabay.com',
  license: null,
});

const body = JSON.stringify([
  {
    word: 'perro',
    definitions: [
      { text: 'a dog', translations: {}, tags: [], levels: [], images: [7, 8] },
      { text: 'a lazy person', translations: {}, tags: [], levels: [], images: [] },
    ],
  },
]);

describe('PresetBodyImages', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('shows the pictures a body names and removes one from the JSON', async () => {
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue({ data: { images: [image(7), image(8)] } });
    const onChange = vi.fn();
    render(<PresetBodyImages body={body} onChange={onChange} />);

    await waitFor(() => expect(screen.getAllByRole('button', { name: 'a dog' })).toHaveLength(2));
    expect(get).toHaveBeenCalledWith('/preset/images', expect.objectContaining({ params: { ids: '7,8' } }));
    // A definition with no pictures is not listed
    expect(screen.queryByText(/a lazy person/)).not.toBeInTheDocument();

    await userEvent.click(screen.getAllByRole('button', { name: 'Remove this picture from the preset' })[0]);
    const saved = JSON.parse(onChange.mock.calls[0][0]);
    expect(saved[0].definitions[0].images).toEqual([8]);
    expect(saved[0].definitions[1].images).toEqual([]);
  });

  it('asks to fix a body that is not JSON', () => {
    const get = vi.spyOn(apiClient, 'get');
    render(<PresetBodyImages body="[{" onChange={vi.fn()} />);
    expect(screen.getByText('Fix the JSON above to see its pictures.')).toBeInTheDocument();
    expect(get).not.toHaveBeenCalled();
  });
});
