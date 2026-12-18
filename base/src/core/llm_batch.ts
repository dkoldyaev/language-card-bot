import type { z } from 'zod';
import { env } from './env';
import {
  type BatchRequestResult,
  createLlmBatch,
  getLlmBatchStatus,
  type LlmRequest,
  type LlmTarget,
  toStrictJsonSchema,
} from './llm_client';

/**
 * Batch mode of the LLM service: requests go to the provider's Batch API (half price, may take
 * up to ~24 h) instead of being answered right away, and the caller waits for the job here.
 */

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Status checks of a running batch job that may fail in a row before the command gives up. */
export const MAX_CONSECUTIVE_BATCH_STATUS_ERRORS = 10;

/**
 * Runs the requests as one batch job of the provider (half price; may take up to ~24 h) and
 * waits for it, polling every LLM_BATCH_POLL_INTERVAL_MS. Results follow the request order.
 */
export async function runLlmBatch(
  llm: LlmTarget,
  requests: LlmRequest[],
  log: (message: string) => void
): Promise<BatchRequestResult[]> {
  const id = await createLlmBatch(llm, requests);
  const startedAt = Date.now();
  log(`Batch job ${id} with ${requests.length} request(s) submitted to ${llm.provider}:${llm.model}; waiting for it...`);

  let consecutiveErrors = 0;
  for (;;) {
    await sleep(env.LLM_BATCH_POLL_INTERVAL_MS);
    // The job keeps running at the provider: a failed status check (provider hiccup, network) is retried
    let status: Awaited<ReturnType<typeof getLlmBatchStatus>> | undefined;
    let checkError: string;
    try {
      status = await getLlmBatchStatus(llm, id);
      checkError = '';
    } catch (err: unknown) {
      checkError = getErrorMessage(err);
    }
    if (!status) {
      consecutiveErrors++;
      if (consecutiveErrors >= MAX_CONSECUTIVE_BATCH_STATUS_ERRORS) {
        throw new Error(
          `LLM batch status for ${id} failed ${consecutiveErrors} times in a row; the job may still be running at the provider. Last error: ${checkError}`
        );
      }
      log(`Batch job ${id} status check failed (${consecutiveErrors}/${MAX_CONSECUTIVE_BATCH_STATUS_ERRORS}), retrying: ${checkError}`);
      continue;
    }
    consecutiveErrors = 0;
    const minutes = Math.round((Date.now() - startedAt) / 60000);
    if (status.state === 'failed') {
      throw new Error(`LLM batch ${id} failed after ${minutes} min: ${status.error}`);
    }
    if (status.state === 'succeeded') {
      log(`Batch job ${id} finished after ${minutes} min.`);
      return status.results;
    }
    log(`Batch job ${id} still running (${minutes} min)...`);
  }
}

/** Requests asked within this window for the same model go out as one batch job. */
const COLLECT_WINDOW_MS = 200;

interface Waiting {
  request: LlmRequest;
  resolve: (data: unknown) => void;
  reject: (error: Error) => void;
}

const groups = new Map<string, { llm: LlmTarget; waiting: Waiting[] }>();
let flushTimer: NodeJS.Timeout | null = null;

async function runGroup(llm: LlmTarget, waiting: Waiting[]): Promise<void> {
  try {
    const results = await runLlmBatch(
      llm,
      waiting.map((w) => w.request),
      (message) => console.log(message)
    );
    waiting.forEach((w, i) => {
      const result = results[i];
      if (!result) w.reject(new Error(`LLM batch returned ${results.length} result(s) for ${waiting.length} request(s)`));
      else if ('error' in result) w.reject(new Error(`LLM batch request failed: ${result.error}`));
      else w.resolve(result.data);
    });
  } catch (err: unknown) {
    const error = err instanceof Error ? err : new Error(String(err));
    for (const w of waiting) w.reject(error);
  }
}

function flush(): void {
  flushTimer = null;
  const ready = [...groups.values()];
  groups.clear();
  for (const { llm, waiting } of ready) void runGroup(llm, waiting);
}

/**
 * The batch-mode counterpart of generateStructured: asks the model through a provider batch job
 * and returns its answer parsed with `schema`. Requests for the same model asked within
 * COLLECT_WINDOW_MS share one job, so callers that ask in parallel pay for one job's latency.
 */
export async function generateStructuredInBatch<T extends z.ZodType>(
  schema: T,
  prompt: string,
  llm: LlmTarget
): Promise<z.output<T>> {
  const data = await new Promise<unknown>((resolve, reject) => {
    const key = `${llm.provider}:${llm.model}`;
    let group = groups.get(key);
    if (!group) {
      group = { llm: { provider: llm.provider, model: llm.model }, waiting: [] };
      groups.set(key, group);
    }
    group.waiting.push({ request: { prompt, jsonSchema: toStrictJsonSchema(schema) }, resolve, reject });
    if (!flushTimer) flushTimer = setTimeout(flush, COLLECT_WINDOW_MS);
  });
  // The LLM service does not check batch answers against their schema
  return schema.parse(data);
}
