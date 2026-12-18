import { type Job, Queue, QueueEvents, UnrecoverableError, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { env } from './env';
import {
  type AskLlm,
  type LlmRequest,
  LlmRequestRejectedError,
  requestLlmService,
  type ServiceTier,
  tierFor,
  toStrictJsonSchema,
} from './llm_client';

/**
 * Every LLM request of the definer is a job of this queue (in the CACHE_URL Redis). The worker
 * sends it to the LLM service, so how many requests run at once and how failures are retried is
 * decided in one place, however many words and pipeline stages are waiting on answers.
 */
const QUEUE_NAME = 'definer-llm';
/** LLM requests the worker sends at once; the rest wait in the queue. */
const WORKER_CONCURRENCY = 16;
/** A failed request (outage, rate limit, invalid output) is tried this many times in total. */
const JOB_ATTEMPTS = 3;
const RETRY_BACKOFF_MS = 2000;
/**
 * A caller stops waiting after this long even if the job never finishes (e.g. no worker runs).
 * A Flex request alone may queue for ~15 minutes at Gemini and be retried.
 */
const WAIT_TIMEOUT_MS = 60 * 60 * 1000;

let queue: Queue<LlmRequest, unknown> | null = null;
let queueEvents: QueueEvents | null = null;

function connection() {
  return new IORedis(env.CACHE_URL, { maxRetriesPerRequest: null });
}

function queueAndEvents() {
  if (!queue || !queueEvents) {
    queue = new Queue<LlmRequest, unknown>(QUEUE_NAME, { connection: connection() });
    queueEvents = new QueueEvents(QUEUE_NAME, { connection: connection() });
  }
  return { queue, queueEvents };
}

/** Runs the jobs of the queue in this process. */
export function startLlmWorker(): Worker<LlmRequest, unknown> {
  const worker = new Worker<LlmRequest, unknown>(
    QUEUE_NAME,
    async (job: Job<LlmRequest, unknown>) => {
      try {
        return await requestLlmService(job.data);
      } catch (err: unknown) {
        if (err instanceof LlmRequestRejectedError) throw new UnrecoverableError(err.message);
        throw err;
      }
    },
    { connection: connection(), concurrency: WORKER_CONCURRENCY }
  );
  worker.on('failed', (job, err) => {
    console.error(`LLM job ${job?.id} failed (attempt ${job?.attemptsMade}/${JOB_ATTEMPTS}): ${err.message}`);
  });
  return worker;
}

/** An AskLlm that puts each request on the queue and waits for the worker's answer. */
export function queuedLlm(serviceUrl: string, tier: ServiceTier): AskLlm {
  return async (schema, prompt, llm) => {
    const { queue, queueEvents } = queueAndEvents();
    const job = await queue.add(
      'generate',
      { serviceUrl, prompt, jsonSchema: toStrictJsonSchema(schema), llm, serviceTier: tierFor(llm, tier) },
      {
        attempts: JOB_ATTEMPTS,
        backoff: { type: 'exponential', delay: RETRY_BACKOFF_MS },
        removeOnComplete: { age: 3600 },
        removeOnFail: { age: 24 * 3600 },
      }
    );
    return schema.parse(await job.waitUntilFinished(queueEvents, WAIT_TIMEOUT_MS));
  };
}
