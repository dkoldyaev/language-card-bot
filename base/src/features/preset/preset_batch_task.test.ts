import type { Preset, PresetGenerationTask, PrismaClient } from '@prisma/client';
import type { Job } from 'bullmq';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type mockDeep, mockReset } from 'vitest-mock-extended';
import { env } from '../../core/env';
import { prisma } from '../../prisma';
import { PRESET_JOB_NAMES, presetBatchQueue } from './preset.queue';
import { presetBatchWorker } from './preset.worker';
import {
  createAndEnqueuePresetBatchTask,
  type PersistedBatchTaskOptions,
  type PersistedBatchTaskState,
  processPollPresetBatch,
  processSubmitPresetBatch,
} from './preset_batch_task.service';

vi.mock('../../prisma');

const prismaMock = prisma as unknown as ReturnType<typeof mockDeep<PrismaClient>>;
const originalFetch = global.fetch;

/** Simulates the PresetGenerationTask table in memory so chained jobs can read and update rows cleanly. */
function installInMemoryTaskStore() {
  const rows = new Map<number, PresetGenerationTask>();
  let nextId = 1;

  prismaMock.presetGenerationTask.create.mockImplementation((async (args: { data: Record<string, unknown> }) => {
    const id = nextId++;
    const now = new Date();
    const row: PresetGenerationTask = {
      id,
      status: (args.data.status as PresetGenerationTask['status']) ?? 'PENDING',
      language: String(args.data.language),
      targetPresetId: (args.data.targetPresetId as number | null) ?? null,
      resultPresetId: (args.data.resultPresetId as number | null) ?? null,
      options: args.data.options as PresetGenerationTask['options'],
      state: args.data.state as PresetGenerationTask['state'],
      activeBatchId: (args.data.activeBatchId as string | null) ?? null,
      error: (args.data.error as string | null) ?? null,
      createdAt: now,
      updatedAt: now,
    };
    rows.set(id, row);
    return structuredClone(row);
  }) as never);

  prismaMock.presetGenerationTask.findUnique.mockImplementation((async (args: { where: { id: number } }) => {
    const found = rows.get(args.where.id);
    return found ? structuredClone(found) : null;
  }) as never);

  prismaMock.presetGenerationTask.update.mockImplementation((async (args: { where: { id: number }; data: Record<string, unknown> }) => {
    const existing = rows.get(args.where.id);
    if (!existing) throw new Error(`Task #${args.where.id} not found`);
    const updated: PresetGenerationTask = {
      ...existing,
      ...(args.data as Partial<PresetGenerationTask>),
      updatedAt: new Date(),
    };
    rows.set(args.where.id, updated);
    return structuredClone(updated);
  }) as never);

  prismaMock.presetGenerationTask.updateMany.mockImplementation((async (args: { where: { id: number }; data: Record<string, unknown> }) => {
    const existing = rows.get(args.where.id);
    if (!existing) return { count: 0 };
    rows.set(args.where.id, {
      ...existing,
      ...(args.data as Partial<PresetGenerationTask>),
      updatedAt: new Date(),
    });
    return { count: 1 };
  }) as never);

  return {
    get: (id: number): PresetGenerationTask => {
      const row = rows.get(id);
      if (!row) throw new Error(`Expected PresetGenerationTask #${id} to exist`);
      return row;
    },
  };
}

describe('Preset Batch Task Chained BullMQ Jobs', () => {
  beforeEach(() => {
    mockReset(prismaMock);
    vi.clearAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('validates that --batch requires --single-request and a definitions upper bound', async () => {
    await expect(
      createAndEnqueuePresetBatchTask({
        language: 'en',
        batch: true,
        singleRequest: false,
      })
    ).rejects.toThrow(/--single-request/);

    await expect(
      createAndEnqueuePresetBatchTask({
        language: 'en',
        batch: true,
        singleRequest: true,
      })
    ).rejects.toThrow(/--definitions-count or --definitions-max-count/);
  });

  it('persists draft in Postgres and drives submitPresetBatch -> delayed pollPresetBatch -> top-up round -> Preset creation', async () => {
    const tasks = installInMemoryTaskStore();
    const submittedBatches: Array<{ id: string; requests: Array<{ prompt: string }> }> = [];
    let batchSeq = 0;
    let pollAttemptForBatch1 = 0;

    global.fetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      const u = String(url);
      // 60% of 2,000 = 1,200 tokens; 1 word with 2 defs × 1 lang = 145 tokens -> 8 words/request
      if (u.includes('/models')) {
        return { ok: true, json: async () => ({ outputTokenLimit: 2000 }) };
      }
      if (u.endsWith('/batches') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as { requests: Array<{ prompt: string }> };
        batchSeq++;
        const id = `batch-${batchSeq}|m`;
        submittedBatches.push({ id, requests: body.requests });
        return { ok: true, json: async () => ({ id }) };
      }
      if (u.includes('/batches/batch-1%7Cm')) {
        pollAttemptForBatch1++;
        if (pollAttemptForBatch1 === 1) {
          return { ok: true, json: async () => ({ state: 'running' }) };
        }
        if (pollAttemptForBatch1 === 2) {
          return { ok: false, status: 503, text: async () => 'Temporary upstream hiccup' };
        }
        // Return 8 unique words from req 1, and 1 duplicate + 1 new word from req 2 (9 words total out of 10 needed -> triggers round 2 for 1 word!)
        return {
          ok: true,
          json: async () => ({
            state: 'succeeded',
            results: [
              {
                data: {
                  words: Array.from({ length: 8 }, (_, idx) => ({
                    word: `word_${idx + 1}`,
                    definitions: [
                      { text: `Definition A for ${idx + 1}`, translations: { ru: `Перевод А ${idx + 1}` } },
                      { text: `Definition B for ${idx + 1}`, translations: { ru: `Перевод Б ${idx + 1}` } },
                    ],
                  })),
                },
              },
              {
                data: {
                  words: [
                    {
                      word: 'word_1', // duplicate across parallel requests in same batch
                      definitions: [
                        { text: 'Duplicate definition A', translations: { ru: 'Дубль А' } },
                        { text: 'Duplicate definition B', translations: { ru: 'Дубль Б' } },
                      ],
                    },
                    {
                      word: 'word_9',
                      definitions: [
                        { text: 'Definition A for 9', translations: { ru: 'Перевод А 9' } },
                        { text: 'Definition B for 9', translations: { ru: 'Перевод Б 9' } },
                      ],
                    },
                  ],
                },
              },
            ],
          }),
        };
      }
      if (u.includes('/batches/batch-2%7Cm')) {
        return {
          ok: true,
          json: async () => ({
            state: 'succeeded',
            results: [
              {
                data: {
                  words: [
                    {
                      word: 'word_10',
                      definitions: [
                        { text: 'Definition A for 10', translations: { ru: 'Перевод А 10' } },
                        { text: 'Definition B for 10', translations: { ru: 'Перевод Б 10' } },
                      ],
                    },
                  ],
                },
              },
            ],
          }),
        };
      }
      throw new Error(`Unexpected fetch URL: ${u}`);
    });

    prismaMock.preset.create.mockResolvedValue({
      id: 77,
      title: 'Preset EN (B1) - 10 words',
      description: null,
      forLanguage: 'en',
      type: 'word-definition',
      body: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    } as Preset);

    // 1. Create persistent task & enqueue initial submitPresetBatch job
    const task = await createAndEnqueuePresetBatchTask({
      language: 'en',
      levels: ['B1'],
      wordsCount: 10,
      translationLanguages: ['ru'],
      singleRequest: true,
      batch: true,
      definitions: { min: 2, max: 2 },
      services: { dictionaryLlm: { provider: 'mistral', model: 'm' } },
    });

    expect(task.status).toBe('PENDING');
    expect(presetBatchQueue.add).toHaveBeenLastCalledWith(
      PRESET_JOB_NAMES.SUBMIT_PRESET_BATCH,
      { taskId: task.id },
      expect.any(Object)
    );

    const processFn = (presetBatchWorker as unknown as { processFn: (job: Partial<Job>) => Promise<unknown> }).processFn;

    // 2. Worker runs submitPresetBatch -> submits batch-1 (8 + 2 words), updates DB to WAITING_BATCH, enqueues delayed pollPresetBatch
    await processFn({ id: 'j1', name: PRESET_JOB_NAMES.SUBMIT_PRESET_BATCH, data: { taskId: task.id } });

    expect(submittedBatches).toHaveLength(1);
    expect(submittedBatches[0].requests).toHaveLength(2);
    expect(tasks.get(task.id).status).toBe('WAITING_BATCH');
    expect(tasks.get(task.id).activeBatchId).toBe('batch-1|m');
    expect(presetBatchQueue.add).toHaveBeenLastCalledWith(
      PRESET_JOB_NAMES.POLL_PRESET_BATCH,
      { taskId: task.id },
      expect.objectContaining({ delay: env.LLM_BATCH_POLL_INTERVAL_MS })
    );

    // 3. Idempotency check: if submitPresetBatch runs again while WAITING_BATCH (e.g. crash recovery), it must NOT create a second paid batch
    await processFn({ id: 'j1-retry', name: PRESET_JOB_NAMES.SUBMIT_PRESET_BATCH, data: { taskId: task.id } });
    expect(submittedBatches).toHaveLength(1);

    // 4. Poll #1: provider reports 'running' -> worker schedules delayed pollPresetBatch and exits immediately
    const poll1 = await processFn({ id: 'j2', name: PRESET_JOB_NAMES.POLL_PRESET_BATCH, data: { taskId: task.id } });
    expect(poll1).toEqual({ status: 'polling' });
    expect(tasks.get(task.id).status).toBe('WAITING_BATCH');

    // 5. Poll #2: transient HTTP 503 -> increments consecutivePollErrors in Postgres and schedules delayed retry
    const poll2 = await processFn({ id: 'j3', name: PRESET_JOB_NAMES.POLL_PRESET_BATCH, data: { taskId: task.id } });
    expect(poll2).toEqual({ status: 'polling' });
    expect((tasks.get(task.id).state as unknown as PersistedBatchTaskState).consecutivePollErrors).toBe(1);

    // 6. Poll #3: batch-1 succeeds with 9 unique words -> saves 9 words in Postgres draft, clears activeBatchId, enqueues submitPresetBatch
    const poll3 = await processFn({ id: 'j4', name: PRESET_JOB_NAMES.POLL_PRESET_BATCH, data: { taskId: task.id } });
    expect(poll3).toEqual({ status: 'round_completed' });
    const afterRound1 = tasks.get(task.id);
    expect(afterRound1.status).toBe('PENDING');
    expect(afterRound1.activeBatchId).toBeNull();
    expect((afterRound1.state as unknown as PersistedBatchTaskState).levelCollected).toHaveLength(9);
    expect(presetBatchQueue.add).toHaveBeenLastCalledWith(
      PRESET_JOB_NAMES.SUBMIT_PRESET_BATCH,
      { taskId: task.id },
      expect.any(Object)
    );

    // 7. Submit Round #2: requests only the missing 1 word, excluding all 9 words collected in Round #1
    await processFn({ id: 'j5', name: PRESET_JOB_NAMES.SUBMIT_PRESET_BATCH, data: { taskId: task.id } });
    expect(submittedBatches).toHaveLength(2);
    expect(submittedBatches[1].requests).toHaveLength(1);
    expect(submittedBatches[1].requests[0].prompt).toContain('exactly 1 unique words');
    expect(submittedBatches[1].requests[0].prompt).toContain('word_1');
    expect(submittedBatches[1].requests[0].prompt).toContain('word_9');

    // 8. Poll Round #2: batch-2 succeeds with word_10 -> enqueues submitPresetBatch
    await processFn({ id: 'j6', name: PRESET_JOB_NAMES.POLL_PRESET_BATCH, data: { taskId: task.id } });
    expect((tasks.get(task.id).state as unknown as PersistedBatchTaskState).levelCollected).toHaveLength(10);

    // 9. Final submitPresetBatch sees all 10 words collected -> creates Preset #77 in Postgres and marks task SUCCEEDED
    const finalRes = await processFn({ id: 'j7', name: PRESET_JOB_NAMES.SUBMIT_PRESET_BATCH, data: { taskId: task.id } });
    expect(finalRes).toMatchObject({ status: 'succeeded', preset: expect.objectContaining({ id: 77 }) });

    const completedTask = tasks.get(task.id);
    expect(completedTask.status).toBe('SUCCEEDED');
    expect(completedTask.resultPresetId).toBe(77);
    expect(completedTask.activeBatchId).toBeNull();

    const savedPresetBody = prismaMock.preset.create.mock.calls[0][0].data.body as Array<{ word: string }>;
    expect(savedPresetBody).toHaveLength(10);
    expect(savedPresetBody.map((w) => w.word)).toEqual([
      'word_1',
      'word_2',
      'word_3',
      'word_4',
      'word_5',
      'word_6',
      'word_7',
      'word_8',
      'word_9',
      'word_10',
    ]);
  });

  it('updates an existing preset and translates old definitions lacking target translations on finalization', async () => {
    const tasks = installInMemoryTaskStore();

    prismaMock.preset.findUnique.mockResolvedValue({
      id: 12,
      title: 'Existing',
      description: null,
      forLanguage: 'en',
      type: 'word-definition',
      body: [{ word: 'old_word', definitions: [{ text: 'Old untranslated definition', translations: {}, tags: [], levels: [] }] }],
      createdAt: new Date(),
      updatedAt: new Date(),
    } as Preset);

    prismaMock.preset.update.mockResolvedValue({
      id: 12,
      title: 'Existing',
      description: null,
      forLanguage: 'en',
      type: 'word-definition',
      body: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    } as Preset);

    global.fetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u.includes('/models')) return { ok: true, json: async () => ({ outputTokenLimit: 8000 }) };
      if (u.endsWith('/batches') && init?.method === 'POST') {
        return { ok: true, json: async () => ({ id: 'batch-upd|g' }) };
      }
      if (u.includes('/batches/batch-upd%7Cg')) {
        return {
          ok: true,
          json: async () => ({
            state: 'succeeded',
            results: [
              {
                data: {
                  words: [
                    {
                      word: 'new_word',
                      definitions: [{ text: 'Fresh definition', translations: { ru: 'Свежее определение' } }],
                    },
                  ],
                },
              },
            ],
          }),
        };
      }
      if (u.includes('/translate')) {
        const body = JSON.parse(String(init?.body)) as { texts: string[] };
        return {
          ok: true,
          json: async () => ({ translations: body.texts.map((t) => `[ru] ${t}`) }),
        };
      }
      throw new Error(`Unexpected fetch URL: ${u}`);
    });

    const task = await createAndEnqueuePresetBatchTask({
      language: 'en',
      presetId: 12,
      wordsCount: 1,
      translationLanguages: ['ru'],
      singleRequest: true,
      batch: true,
      definitions: { min: 1, max: 1 },
      services: { dictionaryLlm: { provider: 'gemini', model: 'g' } },
    });

    expect(task.targetPresetId).toBe(12);
    expect((task.options as unknown as PersistedBatchTaskOptions).presetId).toBe(12);

    await processSubmitPresetBatch(task.id);
    await processPollPresetBatch(task.id);
    await processSubmitPresetBatch(task.id);

    expect(tasks.get(task.id).status).toBe('SUCCEEDED');
    expect(tasks.get(task.id).resultPresetId).toBe(12);
    expect(prismaMock.preset.update).toHaveBeenCalledWith({
      where: { id: 12 },
      data: {
        body: [
          {
            word: 'old_word',
            definitions: [{ text: 'Old untranslated definition', translations: { ru: '[ru] Old untranslated definition' }, tags: [], levels: [] }],
          },
          {
            word: 'new_word',
            definitions: [{ text: 'Fresh definition', translations: { ru: 'Свежее определение' }, tags: [], levels: [] }],
          },
        ],
      },
    });
  });

  it('marks PresetGenerationTask as FAILED when the provider batch job fails', async () => {
    const tasks = installInMemoryTaskStore();

    global.fetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u.includes('/models')) return { ok: true, json: async () => ({ outputTokenLimit: 8000 }) };
      if (u.endsWith('/batches') && init?.method === 'POST') {
        return { ok: true, json: async () => ({ id: 'batch-fail|g' }) };
      }
      if (u.includes('/batches/batch-fail%7Cg')) {
        return { ok: true, json: async () => ({ state: 'failed', error: 'Quota exceeded' }) };
      }
      throw new Error(`Unexpected fetch URL: ${u}`);
    });

    const task = await createAndEnqueuePresetBatchTask({
      language: 'en',
      wordsCount: 2,
      translationLanguages: ['ru'],
      singleRequest: true,
      batch: true,
      definitions: { max: 2 },
      services: { dictionaryLlm: { provider: 'gemini', model: 'g' } },
    });

    await processSubmitPresetBatch(task.id);
    await expect(processPollPresetBatch(task.id)).rejects.toThrow(/Quota exceeded/);

    const failedTask = tasks.get(task.id);
    expect(failedTask.status).toBe('FAILED');
    expect(failedTask.activeBatchId).toBeNull();
    expect(failedTask.error).toContain('Quota exceeded');
  });
});
