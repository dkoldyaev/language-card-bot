import { z } from 'zod';
import { type AskLlm, type LlmTarget, toServiceError, toStrictJsonSchema } from './llm_client';

/**
 * Batch mode of the LLM service: requests go to the provider's Batch API (half price, may take
 * up to ~24 h) instead of being answered right away. The caller waits for the job to finish.
 */

/** Requests asked within this window for the same model go out as one batch job. */
const COLLECT_WINDOW_MS = 200;
/** Status checks of a running job that may fail in a row before its requests fail. */
const MAX_CONSECUTIVE_STATUS_ERRORS = 10;

interface BatchRequest {
  prompt: string;
  jsonSchema: Record<string, unknown>;
}

const BatchStatusSchema = z.discriminatedUnion('state', [
  z.strictObject({ state: z.literal('running') }),
  z.strictObject({
    state: z.literal('succeeded'),
    // Each answer is parsed by the caller with the schema of its request
    results: z.array(z.union([z.strictObject({ data: z.unknown() }), z.strictObject({ error: z.string() })])),
  }),
  z.strictObject({ state: z.literal('failed'), error: z.string() }),
]);
type BatchResult = Extract<z.infer<typeof BatchStatusSchema>, { state: 'succeeded' }>['results'][number];

async function createBatch(batchesUrl: string, llm: LlmTarget, requests: BatchRequest[]): Promise<string> {
  const response = await fetch(batchesUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: llm.provider, model: llm.model, requests }),
  });
  if (!response.ok) throw await toServiceError(response);
  return z.strictObject({ id: z.string().min(1) }).parse(await response.json()).id;
}

async function getBatchStatus(batchesUrl: string, llm: LlmTarget, id: string) {
  const response = await fetch(`${batchesUrl}/${encodeURIComponent(id)}?${new URLSearchParams({ provider: llm.provider })}`);
  if (!response.ok) throw await toServiceError(response);
  return BatchStatusSchema.parse(await response.json());
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Submits the requests as one batch job and waits for it; results follow the request order. */
async function runBatch(
  batchesUrl: string,
  pollIntervalMs: number,
  llm: LlmTarget,
  requests: BatchRequest[]
): Promise<BatchResult[]> {
  const id = await createBatch(batchesUrl, llm, requests);
  const label = `LLM batch job ${id} (${requests.length} request(s), ${llm.provider}:${llm.model})`;
  console.log(`${label} submitted`);
  let consecutiveErrors = 0;
  for (;;) {
    await sleep(pollIntervalMs);
    let status: z.infer<typeof BatchStatusSchema>;
    try {
      status = await getBatchStatus(batchesUrl, llm, id);
      consecutiveErrors = 0;
    } catch (err: unknown) {
      // The job keeps running at the provider: a failed status check is tried again
      consecutiveErrors++;
      const message = err instanceof Error ? err.message : String(err);
      if (consecutiveErrors >= MAX_CONSECUTIVE_STATUS_ERRORS) {
        throw new Error(`${label}: status check failed ${consecutiveErrors} times in a row: ${message}`);
      }
      continue;
    }
    if (status.state === 'failed') throw new Error(`${label} failed: ${status.error}`);
    if (status.state === 'succeeded') {
      console.log(`${label} finished`);
      return status.results;
    }
  }
}

interface Waiting {
  request: BatchRequest;
  resolve: (data: unknown) => void;
  reject: (error: Error) => void;
}

const batchers = new Map<string, AskLlm>();

/**
 * An AskLlm that answers through provider batch jobs. Requests for the same model asked within
 * COLLECT_WINDOW_MS, from any caller of this process, share one job. One batcher per URL.
 */
export function batchLlm(batchesUrl: string, pollIntervalMs: number): AskLlm {
  const key = `${batchesUrl} ${pollIntervalMs}`;
  const existing = batchers.get(key);
  if (existing) return existing;

  const groups = new Map<string, { llm: LlmTarget; waiting: Waiting[] }>();
  let timer: NodeJS.Timeout | null = null;

  const runGroup = async (llm: LlmTarget, waiting: Waiting[]) => {
    try {
      const results = await runBatch(batchesUrl, pollIntervalMs, llm, waiting.map((w) => w.request));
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
  };

  const flush = () => {
    timer = null;
    const ready = [...groups.values()];
    groups.clear();
    for (const { llm, waiting } of ready) void runGroup(llm, waiting);
  };

  const ask: AskLlm = async (schema, prompt, llm) => {
    const data = await new Promise<unknown>((resolve, reject) => {
      const groupKey = `${llm.provider}:${llm.model}`;
      let group = groups.get(groupKey);
      if (!group) {
        group = { llm, waiting: [] };
        groups.set(groupKey, group);
      }
      group.waiting.push({ request: { prompt, jsonSchema: toStrictJsonSchema(schema) }, resolve, reject });
      if (!timer) timer = setTimeout(flush, COLLECT_WINDOW_MS);
    });
    // The LLM service does not check batch answers against their schema
    return schema.parse(data);
  };
  batchers.set(key, ask);
  return ask;
}
