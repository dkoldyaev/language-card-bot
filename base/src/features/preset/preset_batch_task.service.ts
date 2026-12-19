import type { PresetGenerationTask, Prisma } from '@prisma/client';
import { env } from '../../core/env';
import { createLlmBatch, fetchModelOutputTokenLimit, getLlmBatchStatus } from '../../core/llm_client';
import { prisma } from '../../prisma';
import type { LanguageCode } from '../../types/language';
import {
  enqueuePollPresetBatch,
  enqueueSubmitPresetBatch,
  type GeneratePresetJobData,
} from './preset.queue';
import {
  type DefinitionsCount,
  describeDefinitionsCount,
  formatLlmSpec,
  type PresetDto,
  type PresetGenerationOverrides,
  type PresetWordItem,
} from './preset.type';
import {
  buildDictionaryRequest,
  describePresetServices,
  finalizePreset,
  loadExistingPresetForUpdate,
  MAX_CONSECUTIVE_BATCH_STATUS_ERRORS,
  parseDictionaryEntries,
  planDictionaryRequests,
  resolvePresetServices,
  resolveTargetTranslationLanguages,
} from './preset_generator.service';
import { presetImagesLlm } from './preset_images.service';

/** Normalized immutable options saved in PresetGenerationTask.options. */
export interface PersistedBatchTaskOptions {
  language: LanguageCode;
  presetId?: number;
  wordsCount: number;
  /** Every level to collect; `null` represents general (no CEFR level). */
  levels: Array<string | null>;
  theme?: string;
  title?: string;
  description?: string;
  targetLanguages: LanguageCode[];
  callerExcludedWords: string[];
  services?: PresetGenerationOverrides;
  definitions: DefinitionsCount;
  /** Find pictures for the new definitions when the preset is saved. */
  images: boolean;
}

/** Mutable progress saved in PresetGenerationTask.state across chained BullMQ jobs. */
export interface PersistedBatchTaskState {
  wordsPerRequest: number;
  outputTokenLimit: number;
  tokensPerWord: number;
  presetWords: string[];
  existingBodyList: PresetWordItem[];
  currentLevelIndex: number;
  emptyBatchCount: number;
  levelCollected: PresetWordItem[];
  runCollected: PresetWordItem[];
  globalExcludedWords: string[];
  activeBatchSizes: number[];
  activeBatchStartedAt?: string;
  consecutivePollErrors: number;
}

const MAX_EMPTY_BATCH_ATTEMPTS = 5;

function levelLabelOf(level: string | null): string {
  return level ? `Level ${level}` : 'General';
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Validates batch options, creates a persistent PresetGenerationTask draft in PostgreSQL,
 * and enqueues the initial `submitPresetBatch` job in BullMQ.
 */
export async function createAndEnqueuePresetBatchTask(
  input: GeneratePresetJobData,
  onProgress?: (message: string) => void
): Promise<PresetGenerationTask> {
  const log = onProgress ?? (() => {});

  if (!input.singleRequest) {
    throw new Error('Batch mode works only with single-request generation (--single-request).');
  }
  const definitions = input.definitions;
  if (!definitions || definitions.max === undefined) {
    throw new Error(
      'Single-request mode needs an upper bound on definitions per word to size its requests: set --definitions-count or --definitions-max-count.'
    );
  }

  const language = input.language;
  const theme = input.theme?.trim();
  const wordsCount = input.wordsCount && input.wordsCount > 0 ? input.wordsCount : 100;
  const levels: Array<string | null> =
    input.levels && input.levels.length > 0 ? input.levels.map((l) => l.trim().toUpperCase()) : [null];
  const targetLanguages = resolveTargetTranslationLanguages(language, input.translationLanguages);
  // The dictionary requests go out as batch jobs of this task; the Translator, which only fills in
  // old definitions of an updated preset, is asked right away so no worker job waits on it for hours
  const services = resolvePresetServices(input.services, false, false);

  log(
    `Creating persistent batch preset task for language: "${language}", wordsCount: ${wordsCount}, levels: ${
      levels.filter((l): l is string => l !== null).join(', ') || 'none'
    }${theme ? `, theme: "${theme}"` : ''}`
  );
  for (const line of describePresetServices(services, true, true)) {
    log(`  ${line}`);
  }
  const definitionsText = describeDefinitionsCount(definitions);
  if (definitionsText) {
    log(`  definitions per word: ${definitionsText}`);
  }

  const outputTokenLimit = await fetchModelOutputTokenLimit(services.dictionary);
  const plan = planDictionaryRequests({
    maxDefinitions: definitions.max,
    translationLanguagesCount: targetLanguages.length,
    outputTokenLimit,
    llm: services.dictionary,
  });

  const requestsPerLevel = Math.ceil(wordsCount / plan.wordsPerRequest);
  log(
    `  request size: ~${plan.tokensPerWord} output tokens per word, model output limit ${plan.outputTokenLimit} → ` +
      `up to ${plan.wordsPerRequest} word(s) per request, at least ${requestsPerLevel} request(s) per level (chained BullMQ batch jobs)`
  );

  let presetWords: string[] = [];
  let existingBodyList: PresetWordItem[] = [];
  if (input.presetId) {
    const loaded = await loadExistingPresetForUpdate(input.presetId, language, log);
    presetWords = Array.from(loaded.existingWords);
    existingBodyList = loaded.existingBodyList;
  }

  const callerExcludedWords = (input.excludedWords ?? [])
    .map((w) => w.trim().toLowerCase())
    .filter((w) => w.length > 0);

  const persistedOptions: PersistedBatchTaskOptions = {
    language,
    presetId: input.presetId,
    wordsCount,
    levels,
    theme,
    title: input.title,
    description: input.description,
    targetLanguages,
    callerExcludedWords,
    services: input.services,
    definitions,
    images: input.images,
  };

  const initialState: PersistedBatchTaskState = {
    wordsPerRequest: plan.wordsPerRequest,
    outputTokenLimit: plan.outputTokenLimit,
    tokensPerWord: plan.tokensPerWord,
    presetWords,
    existingBodyList,
    currentLevelIndex: 0,
    emptyBatchCount: 0,
    levelCollected: [],
    runCollected: [],
    globalExcludedWords: Array.from(new Set(callerExcludedWords)),
    activeBatchSizes: [],
    consecutivePollErrors: 0,
  };

  const task = await prisma.presetGenerationTask.create({
    data: {
      status: 'PENDING',
      language,
      targetPresetId: input.presetId ?? null,
      options: persistedOptions as unknown as Prisma.InputJsonValue,
      state: initialState as unknown as Prisma.InputJsonValue,
    },
  });

  await enqueueSubmitPresetBatch(task.id);
  log(`Enqueued submitPresetBatch job for PresetGenerationTask #${task.id}.`);
  return task;
}

function mergeLevelIntoRunCollected(runCollected: PresetWordItem[], levelCollected: PresetWordItem[]): PresetWordItem[] {
  const byWord = new Map<string, PresetWordItem>();
  for (const item of runCollected) {
    byWord.set(item.word, { word: item.word, definitions: [...item.definitions] });
  }
  for (const item of levelCollected) {
    const existing = byWord.get(item.word);
    if (existing) {
      const seenTexts = new Set(existing.definitions.map((d) => d.text.toLowerCase()));
      for (const def of item.definitions) {
        if (!seenTexts.has(def.text.toLowerCase())) {
          existing.definitions.push(def);
          seenTexts.add(def.text.toLowerCase());
        }
      }
    } else {
      byWord.set(item.word, { word: item.word, definitions: [...item.definitions] });
    }
  }
  return Array.from(byWord.values());
}

/**
 * Advances levels that already reached `wordsCount` (or exhausted empty retries).
 * If all levels are complete, finalizes the Preset in PostgreSQL and marks the task SUCCEEDED.
 * Otherwise submits the next LLM provider batch job, stores `activeBatchId`, and schedules `pollPresetBatch`.
 */
export async function processSubmitPresetBatch(
  taskId: number,
  onProgress?: (message: string) => void
): Promise<{ status: 'waiting_batch'; batchId: string } | { status: 'succeeded'; preset: PresetDto } | { status: 'noop' }> {
  const log = onProgress ?? (() => {});
  const task = await prisma.presetGenerationTask.findUnique({ where: { id: taskId } });
  if (!task) {
    log(`PresetGenerationTask #${taskId} not found; skipping.`);
    return { status: 'noop' };
  }
  if (task.status === 'SUCCEEDED' || task.status === 'FAILED') {
    log(`PresetGenerationTask #${taskId} is already ${task.status}; skipping.`);
    return { status: 'noop' };
  }
  // Idempotency guard: if a batch was already submitted before a worker crash, resume polling it instead of creating a duplicate paid batch
  if (task.status === 'WAITING_BATCH' && task.activeBatchId) {
    log(
      `PresetGenerationTask #${taskId} already has active batch ${task.activeBatchId}; scheduling poll instead of creating a duplicate batch.`
    );
    await enqueuePollPresetBatch(task.id, env.LLM_BATCH_POLL_INTERVAL_MS);
    return { status: 'waiting_batch', batchId: task.activeBatchId };
  }

  const options = task.options as unknown as PersistedBatchTaskOptions;
  const state = structuredClone(task.state as unknown as PersistedBatchTaskState);
  const services = resolvePresetServices(options.services, false, false);

  while (state.currentLevelIndex < options.levels.length) {
    const levelDone =
      state.levelCollected.length >= options.wordsCount || state.emptyBatchCount >= MAX_EMPTY_BATCH_ATTEMPTS;
    if (!levelDone) {
      break;
    }
    state.runCollected = mergeLevelIntoRunCollected(state.runCollected, state.levelCollected);
    state.levelCollected = [];
    state.emptyBatchCount = 0;
    state.currentLevelIndex++;
  }

  if (state.currentLevelIndex >= options.levels.length) {
    log(
      `[Task #${task.id}] Collection completed across all levels. Total unique words collected: ${state.runCollected.length}.`
    );
    const preset = await finalizePreset({
      language: options.language,
      presetId: options.presetId,
      existingBodyList: state.existingBodyList,
      collectedItems: state.runCollected,
      targetLanguages: options.targetLanguages,
      translator: services.translator,
      levels: options.levels.map((l) => l ?? undefined),
      theme: options.theme,
      title: options.title,
      description: options.description,
      // Asked right away like the Translator here, so no worker job waits hours on a batch
      images: options.images ? presetImagesLlm({ batch: false, flex: false }) : null,
      log: (msg) => log(`[Task #${task.id}] ${msg}`),
    });

    await prisma.presetGenerationTask.update({
      where: { id: task.id },
      data: {
        status: 'SUCCEEDED',
        resultPresetId: preset.id,
        activeBatchId: null,
        error: null,
        state: state as unknown as Prisma.InputJsonValue,
      },
    });

    return { status: 'succeeded', preset };
  }

  const currentLevel = options.levels[state.currentLevelIndex];
  const levelLabel = levelLabelOf(currentLevel);
  const needed = options.wordsCount - state.levelCollected.length;
  const sizes = Array.from({ length: Math.ceil(needed / state.wordsPerRequest) }, (_, i) =>
    Math.min(state.wordsPerRequest, needed - i * state.wordsPerRequest)
  );

  log(
    `[Task #${task.id}] [${levelLabel}] Submitting batch of ${sizes.length} request(s) for ${needed} word(s) ` +
      `(collected so far: ${state.levelCollected.length}/${options.wordsCount})...`
  );

  const requests = sizes.map((count) =>
    buildDictionaryRequest({
      language: options.language,
      level: currentLevel ?? undefined,
      theme: options.theme,
      count,
      excludedWords: state.globalExcludedWords,
      presetWords: state.presetWords,
      targetLanguages: options.targetLanguages,
      definitions: options.definitions,
    })
  );

  const batchId = await createLlmBatch(services.dictionary, requests);
  state.activeBatchSizes = sizes;
  state.activeBatchStartedAt = new Date().toISOString();
  state.consecutivePollErrors = 0;

  await prisma.presetGenerationTask.update({
    where: { id: task.id },
    data: {
      status: 'WAITING_BATCH',
      activeBatchId: batchId,
      state: state as unknown as Prisma.InputJsonValue,
    },
  });

  await enqueuePollPresetBatch(task.id, env.LLM_BATCH_POLL_INTERVAL_MS);
  log(
    `[Task #${task.id}] [${levelLabel}] Batch job ${batchId} submitted to ${formatLlmSpec(services.dictionary)}; ` +
      `scheduled status check in ${env.LLM_BATCH_POLL_INTERVAL_MS} ms.`
  );

  return { status: 'waiting_batch', batchId };
}

/**
 * Checks the status of `task.activeBatchId` once (without holding anything in memory):
 * - If still running: schedules another `pollPresetBatch` job with delay `LLM_BATCH_POLL_INTERVAL_MS`.
 * - If transient check error (< 10 in a row): records the count and schedules another delayed poll.
 * - If failed: marks `PresetGenerationTask` as `FAILED`.
 * - If succeeded: parses and saves collected words into `task.state`, clears `activeBatchId`, and enqueues `submitPresetBatch`
 *   to either top up remaining words, move to the next level, or finalize the Preset.
 */
export async function processPollPresetBatch(
  taskId: number,
  onProgress?: (message: string) => void
): Promise<{ status: 'polling' | 'round_completed' | 'noop' }> {
  const log = onProgress ?? (() => {});
  const task = await prisma.presetGenerationTask.findUnique({ where: { id: taskId } });
  if (!task) {
    log(`PresetGenerationTask #${taskId} not found; skipping.`);
    return { status: 'noop' };
  }
  if (task.status !== 'WAITING_BATCH' || !task.activeBatchId) {
    log(`PresetGenerationTask #${taskId} is in status ${task.status} without an active batch; skipping poll.`);
    return { status: 'noop' };
  }

  const batchId = task.activeBatchId;
  const options = task.options as unknown as PersistedBatchTaskOptions;
  const state = structuredClone(task.state as unknown as PersistedBatchTaskState);
  const services = resolvePresetServices(options.services, false, false);
  const currentLevel = options.levels[state.currentLevelIndex] ?? null;
  const levelLabel = levelLabelOf(currentLevel);
  const startedAtMs = state.activeBatchStartedAt ? Date.parse(state.activeBatchStartedAt) : Date.now();
  const elapsedMin = Math.max(0, Math.round((Date.now() - startedAtMs) / 60000));

  let batchStatus: Awaited<ReturnType<typeof getLlmBatchStatus>>;
  try {
    batchStatus = await getLlmBatchStatus(services.dictionary, batchId);
  } catch (err: unknown) {
    const checkError = getErrorMessage(err);
    state.consecutivePollErrors++;
    if (state.consecutivePollErrors >= MAX_CONSECUTIVE_BATCH_STATUS_ERRORS) {
      const errorMessage = `LLM batch status for ${batchId} failed ${state.consecutivePollErrors} times in a row; the job may still be running at the provider. Last error: ${checkError}`;
      await prisma.presetGenerationTask.update({
        where: { id: task.id },
        data: {
          status: 'FAILED',
          error: errorMessage,
          state: state as unknown as Prisma.InputJsonValue,
        },
      });
      throw new Error(errorMessage);
    }

    await prisma.presetGenerationTask.update({
      where: { id: task.id },
      data: {
        state: state as unknown as Prisma.InputJsonValue,
      },
    });
    log(
      `[Task #${task.id}] [${levelLabel}] Batch ${batchId} status check failed ` +
        `(${state.consecutivePollErrors}/${MAX_CONSECUTIVE_BATCH_STATUS_ERRORS}), retrying in ${env.LLM_BATCH_POLL_INTERVAL_MS} ms: ${checkError}`
    );
    await enqueuePollPresetBatch(task.id, env.LLM_BATCH_POLL_INTERVAL_MS);
    return { status: 'polling' };
  }

  if (state.consecutivePollErrors > 0) {
    state.consecutivePollErrors = 0;
  }

  if (batchStatus.state === 'running') {
    await prisma.presetGenerationTask.update({
      where: { id: task.id },
      data: {
        state: state as unknown as Prisma.InputJsonValue,
      },
    });
    log(
      `[Task #${task.id}] [${levelLabel}] Batch ${batchId} still running (${elapsedMin} min); next check in ${env.LLM_BATCH_POLL_INTERVAL_MS} ms.`
    );
    await enqueuePollPresetBatch(task.id, env.LLM_BATCH_POLL_INTERVAL_MS);
    return { status: 'polling' };
  }

  if (batchStatus.state === 'failed') {
    const errorMessage = `LLM batch ${batchId} failed after ${elapsedMin} min: ${batchStatus.error}`;
    await prisma.presetGenerationTask.update({
      where: { id: task.id },
      data: {
        status: 'FAILED',
        activeBatchId: null,
        error: errorMessage,
        state: state as unknown as Prisma.InputJsonValue,
      },
    });
    throw new Error(errorMessage);
  }

  log(`[Task #${task.id}] [${levelLabel}] Batch ${batchId} finished after ${elapsedMin} min.`);

  const entries: PresetWordItem[] = [];
  batchStatus.results.forEach((result, idx) => {
    if ('error' in result) {
      log(`[Task #${task.id}] [${levelLabel}] Batch request ${idx + 1}/${batchStatus.results.length} failed: ${result.error}`);
      return;
    }
    entries.push(
      ...parseDictionaryEntries(
        result.data,
        { targetLanguages: options.targetLanguages, definitions: options.definitions },
        (msg) => log(`[Task #${task.id}] [${levelLabel}] ${msg}`)
      )
    );
  });

  const existingSet = new Set(state.presetWords);
  const callerExcludedSet = new Set(options.callerExcludedWords);
  const globalExcludedSet = new Set(state.globalExcludedWords);
  const runCollectedSet = new Set(state.runCollected.map((item) => item.word));
  const levelCollectedSet = new Set(state.levelCollected.map((item) => item.word));

  let acceptedInRound = 0;
  for (const entry of entries) {
    // Entry words are lowercase and non-empty: parseDictionaryEntries guarantees it
    const { word } = entry;

    const alreadyExcluded =
      existingSet.has(word) ||
      callerExcludedSet.has(word) ||
      globalExcludedSet.has(word) ||
      runCollectedSet.has(word) ||
      levelCollectedSet.has(word);

    globalExcludedSet.add(word);

    if (alreadyExcluded) {
      log(`[Task #${task.id}] [${levelLabel}] Word "${word}" already excluded or collected. Discarding.`);
      continue;
    }

    if (state.levelCollected.length < options.wordsCount) {
      state.levelCollected.push({ word, definitions: entry.definitions });
      levelCollectedSet.add(word);
      acceptedInRound++;
      log(
        `[Task #${task.id}] [${levelLabel}] Word "${word}" accepted with ${entry.definitions.length} definition(s) ` +
          `(${state.levelCollected.length}/${options.wordsCount}).`
      );
    }
  }

  state.globalExcludedWords = Array.from(globalExcludedSet);
  state.activeBatchSizes = [];
  state.activeBatchStartedAt = undefined;

  if (acceptedInRound === 0) {
    state.emptyBatchCount++;
    if (state.emptyBatchCount >= MAX_EMPTY_BATCH_ATTEMPTS) {
      log(
        `[Task #${task.id}] [${levelLabel}] Warning: LLM returned no new usable words after ${MAX_EMPTY_BATCH_ATTEMPTS} attempts. Stopping collection for this level.`
      );
    }
  } else {
    state.emptyBatchCount = 0;
  }

  await prisma.presetGenerationTask.update({
    where: { id: task.id },
    data: {
      status: 'PENDING',
      activeBatchId: null,
      state: state as unknown as Prisma.InputJsonValue,
    },
  });

  await enqueueSubmitPresetBatch(task.id);
  return { status: 'round_completed' };
}

/** Marks a task as FAILED in PostgreSQL when a BullMQ job exhausts all retries. */
export async function markPresetBatchTaskFailed(taskId: number, errorMessage: string): Promise<void> {
  await prisma.presetGenerationTask.updateMany({
    where: {
      id: taskId,
      status: { in: ['PENDING', 'WAITING_BATCH'] },
    },
    data: {
      status: 'FAILED',
      error: errorMessage,
    },
  });
}
