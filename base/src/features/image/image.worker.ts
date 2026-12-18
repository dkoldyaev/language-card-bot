import { type Job, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { env } from '../../core/env';
import { addPendingImageQueries, addPendingImageReviews, type FetchImagesJobData, type SearchImagesJobData } from './image.queue';
import { searchCandidates } from './image.service';
import { CANDIDATES_PER_QUERY } from './image_query.service';

const redisUrl = env.REDIS_URL;
export const imageWorkerConnection = new IORedis(redisUrl, { maxRetriesPerRequest: null });

/** Makes a round of searches for a meaning and sends what they found to the review. */
export async function processSearchImages(data: SearchImagesJobData): Promise<void> {
  const { queries, made, ...entry } = data;
  const candidates = await searchCandidates(queries, { provider: data.provider, perQuery: CANDIDATES_PER_QUERY });
  if (candidates.length === 0) {
    // Nothing to review: the critic only rewrites searches whose photos it has seen
    return;
  }
  await addPendingImageReviews([{ ...entry, queries: [...made, ...queries], candidates }]);
}

export const imageWorker = new Worker(
  'imageQueue',
  async (job: Job) => {
    if (job.name === 'fetchImages') {
      // Queued before searches were planned in batches: send the meaning to the batches
      const { definitionId, username, wordId } = job.data as FetchImagesJobData;
      await addPendingImageQueries([{ definitionId, username, wordId }]);
      return;
    }
    if (job.name !== 'searchImages') {
      throw new Error(`Unknown image job "${job.name}"`);
    }
    await processSearchImages(job.data as SearchImagesJobData);
  },
  {
    connection: imageWorkerConnection,
    // Image banks cap API calls (Pixabay 100/min, Unsplash 50/h in demo mode) and each job makes
    // up to two searches, so start jobs no faster than the strictest selected bank allows
    limiter: { max: env.IMAGE_QUEUE_RATE_MAX, duration: env.IMAGE_QUEUE_RATE_DURATION_MS },
  }
);

imageWorker.on('failed', (job, err) => {
  console.error(`Image worker job ${job?.id} failed with error:`, err);
});
