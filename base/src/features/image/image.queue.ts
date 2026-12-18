import { type JobsOptions, Queue } from 'bullmq';
import IORedis from 'ioredis';
import { env } from '../../core/env';
import { getUserFeatureFlags } from '../user_features/user_features.service';
import type { ImageProvider } from './image.service';
import type { FoundImage, PhotoKind, Plan } from './image_query.service';

const redisUrl = env.REDIS_URL;
export const imageQueueConnection = new IORedis(redisUrl, { maxRetriesPerRequest: null });

/** LLM work: collecting meanings and found photos into batches, writing searches and reviewing photos. */
export const imageQueryQueue = new Queue('imageQueryQueue', { connection: imageQueueConnection });
/** Image-bank work, one job per meaning and round; its worker keeps to the banks' rate limits. */
export const imageQueue = new Queue('imageQueue', { connection: imageQueueConnection });

/** Meanings waiting for their searches, as JSON of FetchImagesJobData, oldest first. */
export const PENDING_IMAGE_QUERIES_KEY = 'image-queries:pending';
/** Found photos waiting for the review, as JSON of PendingReview, oldest first. */
export const PENDING_IMAGE_REVIEWS_KEY = 'image-reviews:pending';

export interface FetchImagesJobData {
  definitionId: number;
  username?: string;
  wordId?: number;
}

/** A kind of photo that is searched for. */
export type SearchKind = Exclude<PhotoKind, 'none'>;

/**
 * A batch of meanings on its way through the writer and the check. `stage` is the pass to run
 * next; `plan` holds the writer's answer once it ran (batch mode runs one pass per provider job).
 */
export interface PlanImageQueriesJobData {
  targets: FetchImagesJobData[];
  stage: 'write' | 'check';
  plan: Plan | null;
  /** How many times a failed provider batch of this stage was sent again. */
  resubmits: number;
}

export interface PollImageQueriesJobData extends PlanImageQueriesJobData {
  batchId: string;
}

/** One round of searches for a meaning: the planned ones first, then the critic's. */
export interface SearchImagesJobData extends FetchImagesJobData {
  kind: SearchKind;
  provider: ImageProvider;
  /** The searches to make now. */
  queries: string[];
  /** Every search made for the meaning before this round. */
  made: string[];
  /** 1 for the planned searches, 2 for the critic's first retry, and so on. */
  round: number;
}

/** A meaning's photos from one search round, waiting for the review. */
export interface PendingReview extends FetchImagesJobData {
  kind: SearchKind;
  provider: ImageProvider;
  /** Every search made for the meaning, this round's included. */
  queries: string[];
  round: number;
  candidates: FoundImage[];
}

export interface ReviewImagesJobData {
  entries: PendingReview[];
  resubmits: number;
}

export interface PollImageReviewJobData extends ReviewImagesJobData {
  batchId: string;
}

const LLM_JOB_OPTIONS: JobsOptions = {
  removeOnComplete: 100,
  removeOnFail: 200,
  attempts: 3,
  backoff: { type: 'exponential', delay: 30_000 },
};

/**
 * Image generation costs LLM and image-search calls, so it only runs for users with CARD_IMAGES.
 * The meanings wait a moment for others to join them, so one LLM call serves many meanings.
 * Returns whether they were queued.
 */
export async function enqueueFetchImages(userId: number, items: FetchImagesJobData[]): Promise<boolean> {
  if (items.length === 0) return false;
  const features = await getUserFeatureFlags(userId);
  if (!features.cardImages) return false;
  await addPendingImageQueries(items);
  return true;
}

/**
 * Puts items in a waiting list and makes sure one drain job will read it soon. While the
 * deduplication key lives (ttl), the drain job it points to is still delayed, so it will see
 * these items; once the key is gone, a new drain job is made. ttl must not exceed delay.
 */
async function addPending(key: string, drainJob: string, items: unknown[]): Promise<void> {
  await imageQueueConnection.rpush(key, ...items.map((item) => JSON.stringify(item)));
  await imageQueryQueue.add(
    drainJob,
    {},
    {
      delay: env.IMAGE_QUERY_COALESCE_MS,
      deduplication: { id: drainJob, ttl: env.IMAGE_QUERY_COALESCE_MS },
      removeOnComplete: true,
      removeOnFail: 100,
    }
  );
}

/** Puts meanings in line for the next batch of LLM searches. */
export async function addPendingImageQueries(items: FetchImagesJobData[]): Promise<void> {
  await addPending(PENDING_IMAGE_QUERIES_KEY, 'drainImageQueries', items);
}

/** Puts found photos in line for the next batch of LLM reviews. */
export async function addPendingImageReviews(entries: PendingReview[]): Promise<void> {
  if (entries.length === 0) return;
  await addPending(PENDING_IMAGE_REVIEWS_KEY, 'drainImageReviews', entries);
}

export async function enqueuePlanImageQueries(data: PlanImageQueriesJobData): Promise<void> {
  await imageQueryQueue.add('planImageQueries', data, LLM_JOB_OPTIONS);
}

export async function enqueuePollImageQueries(data: PollImageQueriesJobData): Promise<void> {
  await imageQueryQueue.add('pollImageQueries', data, {
    ...LLM_JOB_OPTIONS,
    delay: env.LLM_BATCH_POLL_INTERVAL_MS,
    attempts: 5,
  });
}

export async function enqueueReviewImages(data: ReviewImagesJobData): Promise<void> {
  await imageQueryQueue.add('reviewImages', data, LLM_JOB_OPTIONS);
}

export async function enqueuePollImageReview(data: PollImageReviewJobData): Promise<void> {
  await imageQueryQueue.add('pollImageReview', data, {
    ...LLM_JOB_OPTIONS,
    delay: env.LLM_BATCH_POLL_INTERVAL_MS,
    attempts: 5,
  });
}

/** One search job per meaning and round. */
export async function enqueueSearchImages(searches: SearchImagesJobData[]): Promise<void> {
  const jobs = searches
    .filter((search) => search.queries.length > 0)
    .map((data) => ({
      name: 'searchImages',
      data,
      opts: {
        removeOnComplete: 100,
        removeOnFail: 200,
        // A bank that is down or still answers "too many requests" gets a minute, then two, four, eight
        attempts: 5,
        backoff: { type: 'exponential' as const, delay: 60_000 },
      },
    }));
  if (jobs.length > 0) {
    await imageQueue.addBulk(jobs);
  }
}
