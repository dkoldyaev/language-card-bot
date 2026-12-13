import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getUserFeatureFlags } from '../user_features/user_features.service';
import { enqueueFetchImages, imageQueue } from './image.queue';

vi.mock('ioredis', () => ({ default: vi.fn(function Redis() {}) }));
vi.mock('bullmq', () => ({
  Queue: vi.fn(function Queue() {
    return { addBulk: vi.fn().mockResolvedValue([]) };
  }),
}));
vi.mock('../user_features/user_features.service', () => ({
  getUserFeatureFlags: vi.fn(),
}));

const item = { definitionId: 101, definitionText: 'a round fruit', username: 'john', wordId: 10, wordText: 'apple' };

describe('enqueueFetchImages', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('does not spend image generation on users without CARD_IMAGES', async () => {
    vi.mocked(getUserFeatureFlags).mockResolvedValue({ cardImages: false, multipleDictionaries: false });

    await expect(enqueueFetchImages(5, [item])).resolves.toBe(false);
    expect(imageQueue.addBulk).not.toHaveBeenCalled();
  });

  it('queues one deduplicated job per definition for users with CARD_IMAGES', async () => {
    vi.mocked(getUserFeatureFlags).mockResolvedValue({ cardImages: true, multipleDictionaries: false });

    await expect(enqueueFetchImages(5, [item])).resolves.toBe(true);
    expect(imageQueue.addBulk).toHaveBeenCalledWith([
      expect.objectContaining({ name: 'fetchImages', data: item, opts: expect.objectContaining({ jobId: 'fetch-images-101' }) }),
    ]);
  });

  it('skips the flag lookup when there is nothing to queue', async () => {
    await expect(enqueueFetchImages(5, [])).resolves.toBe(false);
    expect(getUserFeatureFlags).not.toHaveBeenCalled();
  });
});
