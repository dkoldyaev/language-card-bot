import { beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../../core/env';
import { getUserFeatureFlags } from '../user_features/user_features.service';
import {
  addPendingImageReviews,
  enqueueFetchImages,
  enqueueSearchImages,
  imageQueryQueue,
  imageQueue,
  imageQueueConnection,
  type PendingReview,
  type SearchImagesJobData,
} from './image.queue';

vi.mock('ioredis', () => ({
  default: vi.fn(function Redis() {
    return { rpush: vi.fn().mockResolvedValue(1) };
  }),
}));
vi.mock('bullmq', () => ({
  Queue: vi.fn(function Queue() {
    return { add: vi.fn().mockResolvedValue({}), addBulk: vi.fn().mockResolvedValue([]) };
  }),
}));
vi.mock('../user_features/user_features.service', () => ({
  getUserFeatureFlags: vi.fn(),
}));

const item = { definitionId: 101, username: 'john', wordId: 10 };

describe('enqueueFetchImages', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('does not spend image generation on users without CARD_IMAGES', async () => {
    vi.mocked(getUserFeatureFlags).mockResolvedValue({ cardImages: false, multipleDictionaries: false });

    await expect(enqueueFetchImages(5, [item])).resolves.toBe(false);
    expect(imageQueueConnection.rpush).not.toHaveBeenCalled();
    expect(imageQueryQueue.add).not.toHaveBeenCalled();
  });

  it('puts the meanings in line and starts one delayed drain for everything queued meanwhile', async () => {
    vi.mocked(getUserFeatureFlags).mockResolvedValue({ cardImages: true, multipleDictionaries: false });

    await expect(enqueueFetchImages(5, [item])).resolves.toBe(true);

    expect(imageQueueConnection.rpush).toHaveBeenCalledWith('image-queries:pending', JSON.stringify(item));
    const [name, , opts] = vi.mocked(imageQueryQueue.add).mock.calls[0];
    expect(name).toBe('drainImageQueries');
    // The drain must still be waiting while its deduplication key lives, or items would be stranded
    expect(opts?.deduplication?.ttl).toBeLessThanOrEqual(opts?.delay as number);
    expect(opts).toMatchObject({ delay: env.IMAGE_QUERY_COALESCE_MS, deduplication: { id: 'drainImageQueries' } });
  });

  it('skips the flag lookup when there is nothing to queue', async () => {
    await expect(enqueueFetchImages(5, [])).resolves.toBe(false);
    expect(getUserFeatureFlags).not.toHaveBeenCalled();
  });
});

describe('addPendingImageReviews', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('puts found photos in line and starts one delayed review drain', async () => {
    const entry: PendingReview = { ...item, kind: 'object', provider: 'pixabay', queries: ['river bank'], round: 1, candidates: [] };

    await addPendingImageReviews([entry]);

    expect(imageQueueConnection.rpush).toHaveBeenCalledWith('image-reviews:pending', JSON.stringify(entry));
    const [name, , opts] = vi.mocked(imageQueryQueue.add).mock.calls[0];
    expect(name).toBe('drainImageReviews');
    expect(opts?.deduplication?.ttl).toBeLessThanOrEqual(opts?.delay as number);
    expect(opts).toMatchObject({ delay: env.IMAGE_QUERY_COALESCE_MS, deduplication: { id: 'drainImageReviews' } });
  });

  it('queues nothing for no photos', async () => {
    await addPendingImageReviews([]);
    expect(imageQueueConnection.rpush).not.toHaveBeenCalled();
    expect(imageQueryQueue.add).not.toHaveBeenCalled();
  });
});

describe('enqueueSearchImages', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const search: SearchImagesJobData = {
    ...item,
    kind: 'object',
    provider: 'pixabay',
    queries: ['river bank'],
    made: [],
    round: 1,
  };

  it('queues one retried search job per meaning and round with searches', async () => {
    await enqueueSearchImages([search, { ...search, definitionId: 102, queries: [] }]);

    expect(imageQueue.addBulk).toHaveBeenCalledWith([
      expect.objectContaining({
        name: 'searchImages',
        data: search,
        opts: expect.objectContaining({ attempts: 5 }),
      }),
    ]);
  });

  it('queues nothing when no meaning has searches', async () => {
    await enqueueSearchImages([{ ...search, queries: [] }]);
    expect(imageQueue.addBulk).not.toHaveBeenCalled();
  });
});
