import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import { env } from '../../core/env';
import type { GeneratePresetOptions } from './preset_generator.service';

const redisUrl = env.REDIS_URL;
export const presetQueueConnection = new IORedis(redisUrl, { maxRetriesPerRequest: null });

export const PRESET_QUEUE_NAME = 'presetQueue';
export const PRESET_BATCH_QUEUE_NAME = 'presetBatchQueue';

export const PRESET_JOB_NAMES = {
  GENERATE_PRESET: 'generatePreset',
  SUBMIT_PRESET_BATCH: 'submitPresetBatch',
  POLL_PRESET_BATCH: 'pollPresetBatch',
} as const;

export interface GeneratePresetJobData {
  language: GeneratePresetOptions['language'];
  presetId?: number;
  wordsCount?: number;
  levels?: string[];
  theme?: string;
  title?: string;
  description?: string;
  translationLanguages?: string[];
  excludedWords?: string[];
  singleRequest?: GeneratePresetOptions['singleRequest'];
  services?: GeneratePresetOptions['services'];
  definitions?: GeneratePresetOptions['definitions'];
  flex?: GeneratePresetOptions['flex'];
  batch?: GeneratePresetOptions['batch'];
  images: GeneratePresetOptions['images'];
}

export interface PresetBatchTaskJobData {
  taskId: number;
}

export type PresetQueueJobData = GeneratePresetJobData | PresetBatchTaskJobData;

export const presetQueue = new Queue<PresetQueueJobData>(PRESET_QUEUE_NAME, {
  connection: presetQueueConnection,
});

export const presetBatchQueue = new Queue<PresetBatchTaskJobData>(PRESET_BATCH_QUEUE_NAME, {
  connection: presetQueueConnection,
});

const DEFAULT_JOB_OPTIONS = {
  attempts: 10,
  backoff: {
    type: 'exponential' as const,
    delay: 5000,
  },
  removeOnComplete: {
    age: 24 * 3600,
    count: 1000,
  },
  removeOnFail: {
    age: 7 * 24 * 3600,
  },
};

export async function enqueueGeneratePreset(data: GeneratePresetJobData) {
  return await presetQueue.add(PRESET_JOB_NAMES.GENERATE_PRESET, data, DEFAULT_JOB_OPTIONS);
}

export async function enqueueSubmitPresetBatch(taskId: number) {
  return await presetBatchQueue.add(PRESET_JOB_NAMES.SUBMIT_PRESET_BATCH, { taskId }, DEFAULT_JOB_OPTIONS);
}

export async function enqueuePollPresetBatch(taskId: number, delayMs: number) {
  return await presetBatchQueue.add(
    PRESET_JOB_NAMES.POLL_PRESET_BATCH,
    { taskId },
    {
      ...DEFAULT_JOB_OPTIONS,
      delay: delayMs,
    }
  );
}
