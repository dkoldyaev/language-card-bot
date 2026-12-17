import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import { env } from '../../core/env';
import type { LanguageCode } from '../../types/language';

const redisUrl = env.REDIS_URL;
export const queueConnection = new IORedis(redisUrl, { maxRetriesPerRequest: null });

/**
 * The definer and translator are remote services that fail now and then (rate limits, timeouts):
 * a job is tried a few times, waiting 1 s, 2 s, ... in between, before it counts as failed.
 */
export const DICTIONARY_JOB_ATTEMPTS = 3;

export const dictionaryQueue = new Queue('dictionaryQueue', {
  connection: queueConnection,
  defaultJobOptions: {
    attempts: DICTIONARY_JOB_ATTEMPTS,
    backoff: { type: 'exponential', delay: 1000 },
  },
});

export interface FetchDefinitionsItem {
  userId: number;
  username: string;
  wordId: number;
  wordText: string;
  dictionaryId?: number;
}

export async function enqueueFetchDefinitionsBatch(items: FetchDefinitionsItem[]) {
  if (items.length === 0) return;
  await dictionaryQueue.addBulk(
    items.map((item) => ({
      name: 'fetchDefinitions',
      data: item,
    }))
  );
}

export async function enqueueFetchDefinitions(
  userId: number,
  username: string,
  wordId: number,
  wordText: string,
  dictionaryId?: number
) {
  await dictionaryQueue.add('fetchDefinitions', {
    userId,
    username,
    wordId,
    wordText,
    dictionaryId,
  });
}

export interface FetchTranslationDefinitionItem {
  id: number;
  text: string;
}

export async function enqueueFetchTranslations(
  definitions: FetchTranslationDefinitionItem[],
  userId: number,
  username: string,
  wordId: number,
  wordText: string,
  sourceLanguage?: LanguageCode,
  targetLanguage?: LanguageCode
) {
  await dictionaryQueue.add('fetchTranslations', {
    definitions,
    userId,
    username,
    wordId,
    wordText,
    sourceLanguage,
    targetLanguage,
  });
}
