import { type Job, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { env } from '../../core/env';
import { appEvents, Events } from '../../core/events';
import { type BatchRequestResult, createLlmBatch, getLlmBatchStatus, type LlmRequest } from '../../core/llm_client';
import {
  enqueuePlanImageQueries,
  enqueuePollImageQueries,
  enqueuePollImageReview,
  enqueueReviewImages,
  enqueueSearchImages,
  type FetchImagesJobData,
  imageQueueConnection,
  PENDING_IMAGE_QUERIES_KEY,
  PENDING_IMAGE_REVIEWS_KEY,
  type PendingReview,
  type PlanImageQueriesJobData,
  type PollImageQueriesJobData,
  type PollImageReviewJobData,
  type ReviewImagesJobData,
} from './image.queue';
import { attachFoundImages, providerFor, reportImageUses } from './image.service';
import {
  CheckAnswerSchema,
  checkRequest,
  loadWordMeanings,
  MAX_SEARCH_ROUNDS,
  type PassModel,
  type Plan,
  planImageQueries,
  QUERY_SETTINGS,
  REVIEW_SETTINGS,
  ReviewAnswerSchema,
  type ReviewedMeaning,
  type ReviewItem,
  readCheckAnswer,
  readReviewAnswer,
  readWriterAnswer,
  reviewFoundImages,
  reviewRequest,
  targetIdsOf,
  WriterAnswerSchema,
  wordsToCheck,
  writerRequest,
} from './image_query.service';

/** A provider batch that failed is sent again this many times before its meanings go without pictures. */
const MAX_BATCH_RESUBMITS = 3;

/** Pictures for the user's words: direct passes are answered right away (batch passes are jobs of their own). */
const llm = (): PassModel => ({ provider: env.LLM_PROVIDER, model: env.LLM_MODEL, mode: 'standard' });

/** Takes the waiting items off a list in batches of IMAGE_QUERY_BATCH_SIZE; returns how many batches. */
async function drain<T>(key: string, startBatch: (items: T[]) => Promise<void>): Promise<number> {
  let batches = 0;
  for (;;) {
    const raw = await imageQueueConnection.lpop(key, env.IMAGE_QUERY_BATCH_SIZE);
    if (!raw || raw.length === 0) return batches;
    await startBatch(raw.map((item) => JSON.parse(item) as T));
    batches++;
  }
}

/** Splits the waiting meanings into batches, one plan job each. */
export async function drainPendingImageQueries(): Promise<number> {
  return drain<FetchImagesJobData>(PENDING_IMAGE_QUERIES_KEY, async (items) => {
    const targets = new Map(items.map((item) => [item.definitionId, item]));
    await enqueuePlanImageQueries({ targets: [...targets.values()], stage: 'write', plan: null, resubmits: 0 });
  });
}

/** Splits the waiting photos into batches, one review job each. */
export async function drainPendingImageReviews(): Promise<number> {
  return drain<PendingReview>(PENDING_IMAGE_REVIEWS_KEY, async (items) => {
    // A meaning reviewed once per batch: its latest round wins
    const entries = new Map(items.map((item) => [item.definitionId, item]));
    await enqueueReviewImages({ entries: [...entries.values()], resubmits: 0 });
  });
}

/** One search job for every meaning the plan found searches for. */
export async function startSearches(targets: FetchImagesJobData[], plan: Plan): Promise<void> {
  await enqueueSearchImages(
    targets.flatMap((target) => {
      const planned = plan[target.definitionId];
      if (!planned || planned.kind === 'none' || planned.queries.length === 0) return [];
      return [
        {
          ...target,
          kind: planned.kind,
          provider: providerFor(planned.kind),
          queries: planned.queries,
          made: [],
          round: 1,
        },
      ];
    })
  );
}

/** Sends one LLM request as a provider batch; returns its batch id. */
async function submitBatch(request: LlmRequest): Promise<string> {
  return createLlmBatch(llm(), [request]);
}

/** Direct mode runs both passes now; batch mode sends the next pass as a provider batch job. */
export async function processPlanImageQueries(data: PlanImageQueriesJobData): Promise<void> {
  // Meanings deleted since they were queued are left out
  const words = await loadWordMeanings(data.targets.map((t) => t.definitionId));
  if (words.length === 0) return;

  if (env.IMAGE_QUERY_LLM_MODE === 'direct') {
    const { plan } = await planImageQueries(words, QUERY_SETTINGS, { check: true, llm: llm() });
    await startSearches(data.targets, plan);
    return;
  }

  let request: LlmRequest;
  if (data.stage === 'write') {
    request = writerRequest(words, QUERY_SETTINGS);
  } else {
    const toCheck = wordsToCheck(words, data.plan ?? {});
    if (toCheck.length === 0) return;
    request = checkRequest(toCheck, data.plan ?? {}, QUERY_SETTINGS);
  }
  await enqueuePollImageQueries({ ...data, batchId: await submitBatch(request) });
}

/** Reads the answer of a finished provider batch; null when it failed or does not match the schema. */
function readBatchAnswer<T>(result: BatchRequestResult | undefined, parse: (data: unknown) => T): T | null {
  if (!result || 'error' in result) {
    console.error(`Image batch request failed: ${result ? result.error : 'no result'}`);
    return null;
  }
  try {
    return parse(result.data);
  } catch (error) {
    console.error('Image batch answer does not match its schema:', error);
    return null;
  }
}

/** Sends a failed provider batch again, or gives up on its meanings after MAX_BATCH_RESUBMITS. */
async function resubmit(
  what: string,
  ids: number[],
  resubmits: number,
  reason: string,
  again: (resubmits: number) => Promise<void>
): Promise<void> {
  if (resubmits >= MAX_BATCH_RESUBMITS) {
    console.error(`Image ${what} batch failed ${resubmits + 1} times (${reason}); definitions ${ids.join(', ')} get no pictures`);
    return;
  }
  await again(resubmits + 1);
}

export async function processPollImageQueries(data: PollImageQueriesJobData): Promise<void> {
  const status = await getLlmBatchStatus(llm(), data.batchId);
  if (status.state === 'running') {
    await enqueuePollImageQueries(data);
    return;
  }
  const ids = data.targets.map((t) => t.definitionId);
  const { targets, stage, plan: proposed } = data;
  const again = (reason: string) =>
    resubmit(stage, ids, data.resubmits, reason, (resubmits) =>
      enqueuePlanImageQueries({ targets, stage, plan: proposed, resubmits })
    );
  if (status.state === 'failed') return again(status.error);

  const words = await loadWordMeanings(ids);
  if (words.length === 0) return;

  if (data.stage === 'write') {
    const answer = readBatchAnswer(status.results[0], (d) => WriterAnswerSchema.parse(d));
    if (!answer) return again('no valid answer');
    const plan = readWriterAnswer(words, answer, QUERY_SETTINGS);
    if (wordsToCheck(words, plan).length === 0) return;
    await enqueuePlanImageQueries({ targets: data.targets, stage: 'check', plan, resubmits: 0 });
    return;
  }

  const answer = readBatchAnswer(status.results[0], (d) => CheckAnswerSchema.parse(d));
  if (!answer) return again('no valid answer');
  const plan = data.plan ?? {};
  await startSearches(data.targets, readCheckAnswer(wordsToCheck(words, plan), plan, answer, QUERY_SETTINGS));
}

function toReviewItem(entry: PendingReview): ReviewItem {
  return { definitionId: entry.definitionId, kind: entry.kind, queries: entry.queries, candidates: entry.candidates };
}

/**
 * Attaches the photos the review kept and tells the user's open pages; a meaning none of whose
 * photos fit gets another search round with the critic's searches, up to MAX_SEARCH_ROUNDS.
 */
export async function applyReview(entries: PendingReview[], reviewed: Record<number, ReviewedMeaning>): Promise<void> {
  const retries = [];
  for (const entry of entries) {
    const { keep, retryQueries } = reviewed[entry.definitionId] ?? { keep: [], retryQueries: [] };
    const { definitionId, username, wordId } = entry;

    if (keep.length === 0) {
      if (retryQueries.length > 0 && entry.round < MAX_SEARCH_ROUNDS) {
        retries.push({
          definitionId,
          username,
          wordId,
          kind: entry.kind,
          provider: entry.provider,
          queries: retryQueries,
          made: entry.queries,
          round: entry.round + 1,
        });
      }
      continue;
    }

    const attached = await attachFoundImages(definitionId, keep, entry.provider);
    await reportImageUses(entry.provider, keep);
    if (attached.length > 0) {
      appEvents.emit(Events.IMAGE_ADDED, {
        username,
        wordId,
        definitions: [
          {
            id: definitionId,
            images: attached.map((img) => ({ id: img.id, url: img.url, source: img.source })),
          },
        ],
      });
    }
  }
  await enqueueSearchImages(retries);
}

/** Direct mode reviews the photos now; batch mode sends the review as a provider batch job. */
export async function processReviewImages(data: ReviewImagesJobData): Promise<void> {
  const words = await loadWordMeanings(data.entries.map((e) => e.definitionId));
  const existing = new Set(targetIdsOf(words));
  const entries = data.entries.filter((e) => existing.has(e.definitionId));
  if (entries.length === 0) return;
  const items = entries.map(toReviewItem);

  if (env.IMAGE_QUERY_LLM_MODE === 'direct') {
    const { reviewed } = await reviewFoundImages(words, items, REVIEW_SETTINGS, QUERY_SETTINGS, llm());
    await applyReview(entries, reviewed);
    return;
  }

  const batchId = await submitBatch(reviewRequest(words, items, REVIEW_SETTINGS, QUERY_SETTINGS));
  await enqueuePollImageReview({ entries, resubmits: data.resubmits, batchId });
}

export async function processPollImageReview(data: PollImageReviewJobData): Promise<void> {
  const status = await getLlmBatchStatus(llm(), data.batchId);
  if (status.state === 'running') {
    await enqueuePollImageReview(data);
    return;
  }
  const ids = data.entries.map((e) => e.definitionId);
  const again = (reason: string) =>
    resubmit('review', ids, data.resubmits, reason, (resubmits) => enqueueReviewImages({ entries: data.entries, resubmits }));
  if (status.state === 'failed') return again(status.error);

  const answer = readBatchAnswer(status.results[0], (d) => ReviewAnswerSchema.parse(d));
  if (!answer) return again('no valid answer');
  const existing = new Set(targetIdsOf(await loadWordMeanings(ids)));
  const entries = data.entries.filter((e) => existing.has(e.definitionId));
  await applyReview(entries, readReviewAnswer(entries.map(toReviewItem), answer, REVIEW_SETTINGS, QUERY_SETTINGS));
}

export const imageQueryWorkerConnection = new IORedis(env.REDIS_URL, { maxRetriesPerRequest: null });

export const imageQueryWorker = new Worker(
  'imageQueryQueue',
  async (job: Job) => {
    switch (job.name) {
      case 'drainImageQueries':
        await drainPendingImageQueries();
        return;
      case 'planImageQueries':
        await processPlanImageQueries(job.data as PlanImageQueriesJobData);
        return;
      case 'pollImageQueries':
        await processPollImageQueries(job.data as PollImageQueriesJobData);
        return;
      case 'drainImageReviews':
        await drainPendingImageReviews();
        return;
      case 'reviewImages':
        await processReviewImages(job.data as ReviewImagesJobData);
        return;
      case 'pollImageReview':
        await processPollImageReview(job.data as PollImageReviewJobData);
        return;
      default:
        throw new Error(`Unknown image query job "${job.name}"`);
    }
  },
  // One LLM call at a time: a batch already serves many meanings
  { connection: imageQueryWorkerConnection, concurrency: 1 }
);

imageQueryWorker.on('failed', (job, err) => {
  console.error(`Image query job ${job?.name} ${job?.id} failed with error:`, err);
});
