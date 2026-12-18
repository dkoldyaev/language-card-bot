import { beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../../core/env';
import { appEvents, Events } from '../../core/events';
import { createLlmBatch, getLlmBatchStatus } from '../../core/llm_client';
import {
  enqueuePlanImageQueries,
  enqueuePollImageQueries,
  enqueuePollImageReview,
  enqueueReviewImages,
  enqueueSearchImages,
  imageQueueConnection,
  type PendingReview,
} from './image.queue';
import { attachFoundImages, reportImageUses } from './image.service';
import type { CardImage, GeneratedImage } from './image.type';
import {
  type FoundImage,
  loadWordMeanings,
  planImageQueries,
  reviewFoundImages,
  type WordMeanings,
} from './image_query.service';
import {
  applyReview,
  drainPendingImageQueries,
  drainPendingImageReviews,
  processPlanImageQueries,
  processPollImageQueries,
  processPollImageReview,
  processReviewImages,
} from './image_query.worker';

vi.mock('ioredis', () => ({ default: vi.fn(function Redis() {}) }));
vi.mock('bullmq', () => ({
  Worker: vi.fn(function Worker() {
    return { on: vi.fn() };
  }),
}));
vi.mock('./image.queue', () => ({
  imageQueueConnection: { lpop: vi.fn() },
  PENDING_IMAGE_QUERIES_KEY: 'image-queries:pending',
  PENDING_IMAGE_REVIEWS_KEY: 'image-reviews:pending',
  enqueuePlanImageQueries: vi.fn(),
  enqueuePollImageQueries: vi.fn(),
  enqueueReviewImages: vi.fn(),
  enqueuePollImageReview: vi.fn(),
  enqueueSearchImages: vi.fn(),
}));
vi.mock('./image.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./image.service')>()),
  attachFoundImages: vi.fn(),
  reportImageUses: vi.fn(),
}));
vi.mock('../../core/llm_client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../core/llm_client')>()),
  createLlmBatch: vi.fn(),
  getLlmBatchStatus: vi.fn(),
}));
vi.mock('./image_query.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./image_query.service')>()),
  loadWordMeanings: vi.fn(),
  planImageQueries: vi.fn(),
  reviewFoundImages: vi.fn(),
}));

const BANK: WordMeanings = {
  word: 'bank',
  language: 'en',
  meanings: [
    { definitionId: 1, text: 'money' },
    { definitionId: 2, text: 'river' },
  ],
  targetIds: [1, 2],
};
const targets = [
  { definitionId: 1, username: 'john', wordId: 7 },
  { definitionId: 2, username: 'john', wordId: 7 },
];

function photo(name: string, query: string, overrides: Partial<GeneratedImage> = {}): FoundImage {
  return {
    url: `https://cdn.example/${name}.jpg`,
    hotlink: false,
    authorName: 'author',
    authorUrl: null,
    pageUrl: `https://pixabay.com/photos/${name}/`,
    providerName: 'Pixabay',
    providerUrl: 'https://pixabay.com/',
    license: null,
    description: name,
    useUrl: null,
    query,
    ...overrides,
  };
}

const riverPhoto = photo('riverbank, water, grass', 'river bank');
const treePhoto = photo('tree, branch', 'river bank');
const riverEntry: PendingReview = {
  ...targets[1],
  kind: 'object',
  provider: 'pixabay',
  queries: ['river bank'],
  round: 1,
  candidates: [treePhoto, riverPhoto],
};

describe('image query worker', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    env.IMAGE_QUERY_BATCH_SIZE = 2;
    env.IMAGE_QUERY_LLM_MODE = 'direct';
    env.IMAGE_OBJECT_PROVIDER = 'pixabay';
    env.IMAGE_SCENE_PROVIDER = 'unsplash';
    vi.mocked(loadWordMeanings).mockResolvedValue([BANK]);
  });

  describe('drainPendingImageQueries', () => {
    it('splits the waiting meanings into batches, dropping repeats', async () => {
      vi.mocked(imageQueueConnection.lpop)
        .mockResolvedValueOnce([JSON.stringify(targets[0]), JSON.stringify(targets[0])] as never)
        .mockResolvedValueOnce([JSON.stringify(targets[1])] as never)
        .mockResolvedValueOnce(null as never);

      await expect(drainPendingImageQueries()).resolves.toBe(2);

      expect(imageQueueConnection.lpop).toHaveBeenCalledWith('image-queries:pending', 2);
      expect(enqueuePlanImageQueries).toHaveBeenNthCalledWith(1, { targets: [targets[0]], stage: 'write', plan: null, resubmits: 0 });
      expect(enqueuePlanImageQueries).toHaveBeenNthCalledWith(2, { targets: [targets[1]], stage: 'write', plan: null, resubmits: 0 });
    });
  });

  describe('drainPendingImageReviews', () => {
    it('splits the waiting photos into review batches, keeping the latest round of a meaning', async () => {
      const retried = { ...riverEntry, round: 2 };
      vi.mocked(imageQueueConnection.lpop)
        .mockResolvedValueOnce([JSON.stringify(riverEntry), JSON.stringify(retried)] as never)
        .mockResolvedValueOnce(null as never);

      await expect(drainPendingImageReviews()).resolves.toBe(1);

      expect(imageQueueConnection.lpop).toHaveBeenCalledWith('image-reviews:pending', 2);
      expect(enqueueReviewImages).toHaveBeenCalledWith({ entries: [retried], resubmits: 0 });
    });
  });

  describe('processPlanImageQueries', () => {
    it('direct mode: plans the batch now and searches each kind of photo on its own bank', async () => {
      vi.mocked(planImageQueries).mockResolvedValue({
        plan: { 1: { kind: 'scene', queries: ['bank teller'] }, 2: { kind: 'object', queries: ['river bank'] } },
        writer: { meanings: [] },
        check: null,
      });

      await processPlanImageQueries({ targets, stage: 'write', plan: null, resubmits: 0 });

      expect(planImageQueries).toHaveBeenCalledWith([BANK], expect.objectContaining({ maxQueries: 2 }), {
        check: true,
        llm: { provider: env.LLM_PROVIDER, model: env.LLM_MODEL, mode: 'standard' },
      });
      expect(enqueueSearchImages).toHaveBeenCalledWith([
        { ...targets[0], kind: 'scene', provider: 'unsplash', queries: ['bank teller'], made: [], round: 1 },
        { ...targets[1], kind: 'object', provider: 'pixabay', queries: ['river bank'], made: [], round: 1 },
      ]);
    });

    it('searches nothing for a meaning no photo can show', async () => {
      vi.mocked(planImageQueries).mockResolvedValue({
        plan: { 1: { kind: 'none', queries: [] }, 2: { kind: 'object', queries: [] } },
        writer: { meanings: [] },
        check: null,
      });

      await processPlanImageQueries({ targets, stage: 'write', plan: null, resubmits: 0 });

      expect(enqueueSearchImages).toHaveBeenCalledWith([]);
    });

    it('does nothing when the meanings were deleted meanwhile', async () => {
      vi.mocked(loadWordMeanings).mockResolvedValue([]);

      await processPlanImageQueries({ targets, stage: 'write', plan: null, resubmits: 0 });

      expect(planImageQueries).not.toHaveBeenCalled();
      expect(enqueueSearchImages).not.toHaveBeenCalled();
    });

    it('batch mode: sends the writer pass as a provider batch and polls it later', async () => {
      env.IMAGE_QUERY_LLM_MODE = 'batch';
      vi.mocked(createLlmBatch).mockResolvedValue('batch-1');

      await processPlanImageQueries({ targets, stage: 'write', plan: null, resubmits: 0 });

      const [, requests] = vi.mocked(createLlmBatch).mock.calls[0];
      expect(requests).toHaveLength(1);
      expect(requests[0].prompt).toContain('[id 1] "money"');
      expect(enqueuePollImageQueries).toHaveBeenCalledWith({ targets, stage: 'write', plan: null, resubmits: 0, batchId: 'batch-1' });
      expect(planImageQueries).not.toHaveBeenCalled();
    });

    it('batch mode: sends the check only for meanings with proposed searches', async () => {
      env.IMAGE_QUERY_LLM_MODE = 'batch';
      vi.mocked(createLlmBatch).mockResolvedValue('batch-2');

      await processPlanImageQueries({
        targets,
        stage: 'check',
        plan: { 1: { kind: 'object', queries: ['bank building'] }, 2: { kind: 'none', queries: [] } },
        resubmits: 0,
      });

      const [, requests] = vi.mocked(createLlmBatch).mock.calls[0];
      expect(requests[0].prompt).toContain('[id 1] "money" → object photo, proposed searches: ["bank building"]');
      expect(requests[0].prompt).toContain('(context only) "river"');
    });
  });

  describe('processPollImageQueries', () => {
    const polling = { targets, stage: 'write' as const, plan: null, resubmits: 0, batchId: 'batch-1' };

    it('polls again while the batch runs', async () => {
      vi.mocked(getLlmBatchStatus).mockResolvedValue({ state: 'running' });

      await processPollImageQueries(polling);

      expect(enqueuePollImageQueries).toHaveBeenCalledWith(polling);
    });

    it('sends the batch again when it failed', async () => {
      vi.mocked(getLlmBatchStatus).mockResolvedValue({ state: 'failed', error: 'expired' });

      await processPollImageQueries(polling);

      expect(enqueuePlanImageQueries).toHaveBeenCalledWith({ targets, stage: 'write', plan: null, resubmits: 1 });
    });

    it('gives up after sending a failed batch again three times', async () => {
      vi.mocked(getLlmBatchStatus).mockResolvedValue({ state: 'failed', error: 'expired' });
      vi.spyOn(console, 'error').mockImplementation(() => {});

      await processPollImageQueries({ ...polling, resubmits: 3 });

      expect(enqueuePlanImageQueries).not.toHaveBeenCalled();
    });

    it('queues the check with the writer plan when the writer batch is done', async () => {
      vi.mocked(getLlmBatchStatus).mockResolvedValue({
        state: 'succeeded',
        results: [
          { data: { meanings: [{ id: 1, kind: 'object', picture: 'a bank branch', queries: ['bank building'] }] } },
        ],
      });
      vi.spyOn(console, 'error').mockImplementation(() => {});

      await processPollImageQueries(polling);

      expect(enqueuePlanImageQueries).toHaveBeenCalledWith({
        targets,
        stage: 'check',
        plan: { 1: { kind: 'object', queries: ['bank building'] }, 2: { kind: 'none', queries: [] } },
        resubmits: 0,
      });
    });

    it('sends the batch again when its answer does not match the schema', async () => {
      vi.mocked(getLlmBatchStatus).mockResolvedValue({ state: 'succeeded', results: [{ data: { queries: ['bank'] } }] });
      vi.spyOn(console, 'error').mockImplementation(() => {});

      await processPollImageQueries(polling);

      expect(enqueuePlanImageQueries).toHaveBeenCalledWith({ targets, stage: 'write', plan: null, resubmits: 1 });
    });

    it('queues the searches when the check batch is done', async () => {
      vi.mocked(getLlmBatchStatus).mockResolvedValue({
        state: 'succeeded',
        results: [
          {
            data: {
              meanings: [{ id: 1, checks: [{ query: 'bank building', verdict: 'keep', reason: 'branches' }], queries: ['bank building'] }],
            },
          },
        ],
      });

      await processPollImageQueries({
        ...polling,
        stage: 'check',
        plan: { 1: { kind: 'object', queries: ['bank building'] }, 2: { kind: 'none', queries: [] } },
      });

      expect(enqueueSearchImages).toHaveBeenCalledWith([
        { ...targets[0], kind: 'object', provider: 'pixabay', queries: ['bank building'], made: [], round: 1 },
      ]);
    });
  });

  describe('applyReview', () => {
    it('attaches the kept photos, reports their use and tells the open pages', async () => {
      const card = { id: 9, url: '/api/v1/image/9/file', source: 'pixabay' } as CardImage;
      vi.mocked(attachFoundImages).mockResolvedValue([card]);
      const emit = vi.spyOn(appEvents, 'emit');

      await applyReview([riverEntry], { 2: { keep: [riverPhoto], retryQueries: [] } });

      expect(attachFoundImages).toHaveBeenCalledWith(2, [riverPhoto], 'pixabay');
      expect(reportImageUses).toHaveBeenCalledWith('pixabay', [riverPhoto]);
      expect(emit).toHaveBeenCalledWith(Events.IMAGE_ADDED, {
        username: 'john',
        wordId: 7,
        definitions: [{ id: 2, images: [{ id: 9, url: card.url, source: 'pixabay' }] }],
      });
      expect(enqueueSearchImages).toHaveBeenCalledWith([]);
    });

    it("searches again with the critic's searches when no photo fit", async () => {
      await applyReview([riverEntry], { 2: { keep: [], retryQueries: ['riverbank grass'] } });

      expect(attachFoundImages).not.toHaveBeenCalled();
      expect(enqueueSearchImages).toHaveBeenCalledWith([
        { ...targets[1], kind: 'object', provider: 'pixabay', queries: ['riverbank grass'], made: ['river bank'], round: 2 },
      ]);
    });

    it('stops after the last search round', async () => {
      await applyReview([{ ...riverEntry, round: 2 }], { 2: { keep: [], retryQueries: ['riverbank grass'] } });

      expect(enqueueSearchImages).toHaveBeenCalledWith([]);
    });
  });

  describe('processReviewImages', () => {
    it('direct mode: reviews the batch now and applies the verdicts', async () => {
      vi.mocked(reviewFoundImages).mockResolvedValue({
        reviewed: { 2: { keep: [], retryQueries: ['riverbank grass'] } },
        answer: { meanings: [] },
      });

      await processReviewImages({ entries: [riverEntry], resubmits: 0 });

      expect(reviewFoundImages).toHaveBeenCalledWith(
        [BANK],
        [{ definitionId: 2, kind: 'object', queries: ['river bank'], candidates: [treePhoto, riverPhoto] }],
        expect.objectContaining({ maxImages: 3 }),
        expect.objectContaining({ maxQueries: 2 }),
        { provider: env.LLM_PROVIDER, model: env.LLM_MODEL, mode: 'standard' }
      );
      expect(enqueueSearchImages).toHaveBeenCalledWith([expect.objectContaining({ definitionId: 2, round: 2 })]);
    });

    it('leaves out meanings deleted meanwhile', async () => {
      vi.mocked(loadWordMeanings).mockResolvedValue([]);

      await processReviewImages({ entries: [riverEntry], resubmits: 0 });

      expect(reviewFoundImages).not.toHaveBeenCalled();
    });

    it('batch mode: sends the review as a provider batch with each photo description', async () => {
      env.IMAGE_QUERY_LLM_MODE = 'batch';
      vi.mocked(createLlmBatch).mockResolvedValue('batch-3');

      await processReviewImages({ entries: [riverEntry], resubmits: 0 });

      const [, requests] = vi.mocked(createLlmBatch).mock.calls[0];
      expect(requests[0].prompt).toContain('2. "riverbank, water, grass"');
      expect(requests[0].prompt).toContain('(context only) "money"');
      expect(enqueuePollImageReview).toHaveBeenCalledWith({ entries: [riverEntry], resubmits: 0, batchId: 'batch-3' });
    });
  });

  describe('processPollImageReview', () => {
    const polling = { entries: [riverEntry], resubmits: 0, batchId: 'batch-3' };

    it('keeps only photos whose evidence is in their description', async () => {
      vi.mocked(attachFoundImages).mockResolvedValue([]);
      vi.mocked(getLlmBatchStatus).mockResolvedValue({
        state: 'succeeded',
        results: [
          {
            data: {
              meanings: [
                {
                  id: 2,
                  photos: [
                    { n: 1, evidence: 'riverbank', fits: true },
                    { n: 2, evidence: 'riverbank', fits: true },
                  ],
                  retryQueries: [],
                },
              ],
            },
          },
        ],
      });

      await processPollImageReview(polling);

      expect(attachFoundImages).toHaveBeenCalledWith(2, [riverPhoto], 'pixabay');
    });

    it('sends the review again when it failed', async () => {
      vi.mocked(getLlmBatchStatus).mockResolvedValue({ state: 'failed', error: 'expired' });

      await processPollImageReview(polling);

      expect(enqueueReviewImages).toHaveBeenCalledWith({ entries: [riverEntry], resubmits: 1 });
    });

    it('polls again while the batch runs', async () => {
      vi.mocked(getLlmBatchStatus).mockResolvedValue({ state: 'running' });

      await processPollImageReview(polling);

      expect(enqueuePollImageReview).toHaveBeenCalledWith(polling);
    });
  });
});
