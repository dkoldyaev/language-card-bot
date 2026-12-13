import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import { env } from '../../core/env';
import { getUserFeatureFlags } from '../user_features/user_features.service';

const redisUrl = env.REDIS_URL;
export const imageQueueConnection = new IORedis(redisUrl, { maxRetriesPerRequest: null });

export const imageQueue = new Queue('imageQueue', { connection: imageQueueConnection });

export interface FetchImagesJobData {
  definitionId: number;
  definitionText: string;
  username?: string;
  wordId?: number;
  wordText?: string;
}

/**
 * Image generation costs LLM and image-search calls, so it only runs for users with CARD_IMAGES.
 * Returns whether the jobs were queued.
 */
export async function enqueueFetchImages(userId: number, items: FetchImagesJobData[]): Promise<boolean> {
  if (items.length === 0) return false;
  const features = await getUserFeatureFlags(userId);
  if (!features.cardImages) return false;
  await imageQueue.addBulk(
    items.map((item) => ({
      name: 'fetchImages',
      data: item,
      opts: {
        jobId: `fetch-images-${item.definitionId}`,
        removeOnComplete: 100,
        removeOnFail: 200,
      },
    }))
  );
  return true;
}
