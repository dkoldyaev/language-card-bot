import { type Job, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { env } from '../../core/env';
import {
  type GeneratePresetJobData,
  PRESET_JOB_NAMES,
  PRESET_QUEUE_NAME,
  type PresetBatchTaskJobData,
  type PresetQueueJobData,
} from './preset.queue';
import {
  createAndEnqueuePresetBatchTask,
  markPresetBatchTaskFailed,
  processPollPresetBatch,
  processSubmitPresetBatch,
} from './preset_batch_task.service';
import { generatePreset } from './preset_generator.service';

const redisUrl = env.REDIS_URL;
export const presetWorkerConnection = new IORedis(redisUrl, { maxRetriesPerRequest: null });

export const presetWorker = new Worker<PresetQueueJobData>(
  PRESET_QUEUE_NAME,
  async (job: Job<PresetQueueJobData>) => {
    const log = (msg: string) => console.log(`[presetWorker job #${job.id} (${job.name})] ${msg}`);

    if (job.name === PRESET_JOB_NAMES.SUBMIT_PRESET_BATCH) {
      const { taskId } = job.data as PresetBatchTaskJobData;
      return await processSubmitPresetBatch(taskId, log);
    }

    if (job.name === PRESET_JOB_NAMES.POLL_PRESET_BATCH) {
      const { taskId } = job.data as PresetBatchTaskJobData;
      return await processPollPresetBatch(taskId, log);
    }

    const data = job.data as GeneratePresetJobData;

    // Legacy / fallback safety: if a generatePreset job was enqueued with batch=true, delegate it to the persistent batch task chain
    if (data.batch) {
      const task = await createAndEnqueuePresetBatchTask(data, log);
      return { taskId: task.id };
    }

    console.log(
      `[presetWorker] Starting job #${job.id} for language: "${data.language}"` +
        `${data.levels ? `, levels: "${data.levels.join(',')}"` : ''}` +
        `${data.theme ? `, theme: "${data.theme}"` : ''}` +
        ` (wordsCount: ${data.wordsCount ?? 100})...`
    );

    const result = await generatePreset({
      language: data.language,
      presetId: data.presetId,
      wordsCount: data.wordsCount,
      levels: data.levels,
      theme: data.theme,
      title: data.title,
      description: data.description,
      translationLanguages: data.translationLanguages,
      excludedWords: data.excludedWords ? new Set(data.excludedWords) : undefined,
      singleRequest: data.singleRequest,
      services: data.services,
      definitions: data.definitions,
      flex: data.flex,
      batch: false,
      onProgress: log,
    });

    console.log(`[presetWorker] Successfully completed job #${job.id}: Preset #${result.id} ("${result.title}").`);
    return { presetId: result.id, title: result.title };
  },
  {
    connection: presetWorkerConnection,
    concurrency: 1,
  }
);

presetWorker.on('failed', async (job, err) => {
  console.error(
    `[presetWorker] Job #${job?.id} (${job?.name}, attemptsMade: ${job?.attemptsMade}/${job?.opts.attempts}) failed with error:`,
    err
  );

  if (
    job &&
    (job.name === PRESET_JOB_NAMES.SUBMIT_PRESET_BATCH || job.name === PRESET_JOB_NAMES.POLL_PRESET_BATCH) &&
    job.opts.attempts !== undefined &&
    job.attemptsMade >= job.opts.attempts
  ) {
    const { taskId } = job.data as PresetBatchTaskJobData;
    if (typeof taskId === 'number') {
      await markPresetBatchTaskFailed(taskId, err.message).catch((markErr) => {
        console.error(`[presetWorker] Failed to mark PresetGenerationTask #${taskId} as FAILED:`, markErr);
      });
    }
  }
});
