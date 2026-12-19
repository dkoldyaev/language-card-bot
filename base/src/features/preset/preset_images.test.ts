import { beforeEach, describe, expect, it, vi } from 'vitest';
import { reportImageUses, saveFoundImages, searchCandidates } from '../image/image.service';
import type { CardImage } from '../image/image.type';
import { type FoundImage, planImageQueries, reviewFoundImages } from '../image/image_query.service';
import type { PresetWordItem } from './preset.type';
import { findPresetImages } from './preset_images.service';

vi.mock('../../core/env', async (importOriginal) => {
  const { env } = await importOriginal<typeof import('../../core/env')>();
  // No pause between searches in tests
  return { env: { ...env, IMAGE_QUEUE_RATE_MAX: 1000, IMAGE_QUEUE_RATE_DURATION_MS: 1, IMAGE_QUERY_BATCH_SIZE: 20 } };
});
vi.mock('../image/image.service', () => ({
  providerFor: () => 'mock',
  searchCandidates: vi.fn(),
  saveFoundImages: vi.fn(),
  reportImageUses: vi.fn(),
}));
vi.mock('../image/image_query.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../image/image_query.service')>()),
  planImageQueries: vi.fn(),
  reviewFoundImages: vi.fn(),
}));

const llm = { provider: 'mock' as const, model: 'mock', mode: 'standard' as const };

const photo = (n: number, query: string): FoundImage => ({
  url: `https://example.com/${n}.jpg`,
  hotlink: true,
  authorName: 'Author',
  authorUrl: null,
  pageUrl: `https://example.com/page/${n}`,
  providerName: 'Mock',
  providerUrl: 'https://example.com',
  license: null,
  description: 'a photo',
  useUrl: null,
  query,
});

const def = (text: string, images?: number[]) => ({ text, translations: {}, tags: [], levels: [], ...(images ? { images } : {}) });

describe('findPresetImages', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(saveFoundImages).mockImplementation(async (found) =>
      found.map((f) => ({ id: Number(f.url.match(/(\d+)\.jpg/)?.[1]) }) as CardImage)
    );
  });

  it('keeps the ids of the reviewed photos, [] when none fits, and skips definitions searched before', async () => {
    const items: PresetWordItem[] = [
      { word: 'perro', definitions: [def('a dog'), def('a lazy person'), def('already searched', [42])] },
      { word: 'gato', definitions: [def('a cat')] },
    ];
    // Ids follow the definitions' order in the run: 1 dog, 2 lazy person, 3 already searched, 4 cat
    vi.mocked(planImageQueries).mockResolvedValue({
      plan: { 1: { kind: 'object', queries: ['dog'] }, 2: { kind: 'none', queries: [] }, 4: { kind: 'object', queries: ['cat'] } },
      writer: { meanings: [] },
      check: null,
    } as never);
    vi.mocked(searchCandidates).mockImplementation(async (queries) => {
      if (queries[0] === 'dog') return [photo(10, 'dog'), photo(11, 'dog')];
      if (queries[0] === 'cat') return [photo(20, 'cat')];
      return [photo(21, 'kitten')];
    });
    vi.mocked(reviewFoundImages)
      // First round: the dog keeps a photo, the cat none, with a retry search
      .mockResolvedValueOnce({
        reviewed: { 1: { keep: [photo(11, 'dog')], retryQueries: [] }, 4: { keep: [], retryQueries: ['kitten'] } },
        answer: { meanings: [] },
      })
      .mockResolvedValueOnce({ reviewed: { 4: { keep: [photo(21, 'kitten')], retryQueries: [] } }, answer: { meanings: [] } });

    const result = await findPresetImages({ items, language: 'es', llm, log: () => {} });

    expect(items[0].definitions.map((d) => d.images)).toEqual([[11], [], [42]]);
    expect(items[1].definitions[0].images).toEqual([21]);
    expect(result).toEqual({ searched: 3, withImages: 2, failed: 0 });

    // The planner saw the searched definition as context only
    const [words] = vi.mocked(planImageQueries).mock.calls[0];
    expect(words[0]).toMatchObject({ word: 'perro', language: 'es', targetIds: [1, 2] });
    expect(words[0].meanings.map((m) => m.text)).toEqual(['a dog', 'a lazy person', 'already searched']);
    // The second review round may not ask for yet another retry
    expect(vi.mocked(reviewFoundImages).mock.calls[1][2]).toMatchObject({ retry: false });
    expect(reportImageUses).toHaveBeenCalledTimes(2);
  });

  it('leaves definitions without images when the planner fails, so a later run tries again', async () => {
    const items: PresetWordItem[] = [{ word: 'perro', definitions: [def('a dog')] }];
    vi.mocked(planImageQueries).mockRejectedValue(new Error('LLM is down'));

    const result = await findPresetImages({ items, language: 'es', llm, log: () => {} });

    expect(items[0].definitions[0].images).toBeUndefined();
    expect(result).toEqual({ searched: 1, withImages: 0, failed: 1 });
    expect(saveFoundImages).not.toHaveBeenCalled();
  });

  it('does nothing when every definition was searched before', async () => {
    const items: PresetWordItem[] = [{ word: 'perro', definitions: [def('a dog', [])] }];

    const result = await findPresetImages({ items, language: 'es', llm, log: () => {} });

    expect(result).toEqual({ searched: 0, withImages: 0, failed: 0 });
    expect(planImageQueries).not.toHaveBeenCalled();
  });
});
