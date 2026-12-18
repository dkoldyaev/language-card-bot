import { Agent, fetch as undiciFetch } from 'undici';
import { z } from 'zod';
import { env } from './env';

/**
 * Typed client of the LLM service. Every answer is described by a zod schema: the strict JSON
 * Schema sent to the service is generated from it, and the answer is parsed with it. The service
 * itself checks a generate answer against that JSON Schema before returning it.
 */

export const LLM_PROVIDERS = ['mistral', 'gemini', 'mock'] as const;
export type LlmProvider = (typeof LLM_PROVIDERS)[number];

/** "flex": Gemini Flex inference — half price, minutes of latency. Other providers have no Flex. */
export type ServiceTier = 'standard' | 'flex';

/**
 * How the Definer or Translator asks its LLM: "standard" answers right away; "flex" uses Gemini
 * Flex inference (half price, minutes of latency; other providers run at standard); "batch" goes
 * through the provider's Batch API (half price, may take up to ~24 h), and the caller waits for it.
 */
export type LlmMode = 'standard' | 'flex' | 'batch';

/**
 * For calls to the Definer and Translator in flex and batch modes: they answer only when their
 * Flex requests or batch jobs finish, which may take hours, while fetch gives up after 5 minutes
 * without response headers.
 */
export const noTimeoutAgent = new Agent({ headersTimeout: 0, bodyTimeout: 0 });

export interface LlmTarget {
  provider: LlmProvider;
  model: string;
}

export interface LlmTargetWithTier extends LlmTarget {
  serviceTier: ServiceTier;
}

export type JsonSchema = Record<string, unknown>;

/** One prompt with the strict JSON Schema of its answer. */
export interface LlmRequest {
  prompt: string;
  jsonSchema: JsonSchema;
}

/** Error codes the LLM service answers with. */
const LlmErrorBodySchema = z.strictObject({
  error: z.enum(['INVALID_REQUEST', 'OUTPUT_TRUNCATED', 'INVALID_OUTPUT', 'INTERNAL']),
  message: z.string(),
});
export type LlmErrorCode = z.infer<typeof LlmErrorBodySchema>['error'];

export class LlmServiceError extends Error {
  constructor(
    readonly status: number,
    readonly code: LlmErrorCode | 'UNKNOWN',
    message: string
  ) {
    super(message);
    this.name = 'LlmServiceError';
  }
}

/**
 * The strict JSON Schema of a zod schema. Answer schemas are built from `z.strictObject` with
 * no optional keys, so every object comes out with all properties required and
 * `additionalProperties: false`; the LLM service rejects anything else.
 */
export function toStrictJsonSchema(schema: z.ZodType): JsonSchema {
  const { $schema: _, ...jsonSchema } = z.toJSONSchema(schema, {
    unrepresentable: 'throw',
    override: (ctx) => {
      // z.int() adds the safe-integer range, which providers do not need
      if (ctx.jsonSchema.type === 'integer') {
        delete ctx.jsonSchema.minimum;
        delete ctx.jsonSchema.maximum;
      }
    },
  });
  return jsonSchema;
}

/**
 * Agent for calls to the LLM service. Node's fetch gives up after 5 minutes without response
 * headers, but a Gemini Flex request may queue for ~15 minutes and be retried by the LLM service.
 */
const llmAgent = new Agent({ headersTimeout: env.LLM_API_TIMEOUT_MS, bodyTimeout: env.LLM_API_TIMEOUT_MS });

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function toServiceError(response: { status: number; text(): Promise<string> }): Promise<LlmServiceError> {
  const text = await response.text();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    body = undefined;
  }
  const parsed = LlmErrorBodySchema.safeParse(body);
  return parsed.success
    ? new LlmServiceError(response.status, parsed.data.error, `LLM service error (${response.status} ${parsed.data.error}): ${parsed.data.message}`)
    : new LlmServiceError(response.status, 'UNKNOWN', `LLM service error (${response.status}): ${text}`);
}

/** Asks the model and returns its answer, parsed with `schema`. */
export async function generateStructured<T extends z.ZodType>(
  schema: T,
  prompt: string,
  llm: LlmTargetWithTier
): Promise<z.output<T>> {
  let response: Awaited<ReturnType<typeof undiciFetch>>;
  try {
    response = await undiciFetch(env.LLM_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt,
        provider: llm.provider,
        model: llm.model,
        jsonSchema: toStrictJsonSchema(schema),
        serviceTier: llm.serviceTier,
      }),
      dispatcher: llmAgent,
    });
  } catch (err: unknown) {
    throw new Error(
      `Failed to connect to LLM service at ${env.LLM_API_URL}: ${getErrorMessage(err)}. Please verify that the LLM service is running and accessible.`
    );
  }
  if (!response.ok) {
    throw await toServiceError(response);
  }
  const body = z.strictObject({ data: z.unknown() }).parse(await response.json());
  return schema.parse(body.data);
}

/** Submits the requests as one provider batch job via the LLM service and returns its job ID. */
export async function createLlmBatch(llm: LlmTarget, requests: LlmRequest[]): Promise<string> {
  let response: Response;
  try {
    response = await fetch(env.LLM_BATCHES_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: llm.provider, model: llm.model, requests }),
    });
  } catch (err: unknown) {
    throw new Error(`Failed to connect to LLM service at ${env.LLM_BATCHES_API_URL}: ${getErrorMessage(err)}.`);
  }
  if (!response.ok) {
    throw await toServiceError(response);
  }
  return z.strictObject({ id: z.string().min(1) }).parse(await response.json()).id;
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
export type BatchJobStatus = z.infer<typeof BatchStatusSchema>;
export type BatchRequestResult = Extract<BatchJobStatus, { state: 'succeeded' }>['results'][number];

/** Checks the current status of a submitted provider batch job via the LLM service. */
export async function getLlmBatchStatus(llm: LlmTarget, id: string): Promise<BatchJobStatus> {
  const url = `${env.LLM_BATCHES_API_URL}/${encodeURIComponent(id)}?${new URLSearchParams({ provider: llm.provider })}`;
  let response: Response;
  try {
    response = await fetch(url);
  } catch (err: unknown) {
    throw new Error(getErrorMessage(err));
  }
  if (!response.ok) {
    throw await toServiceError(response);
  }
  return BatchStatusSchema.parse(await response.json());
}

/** Most tokens the model may produce in one response, as reported by its provider. */
export async function fetchModelOutputTokenLimit(llm: LlmTarget): Promise<number> {
  const url = `${env.LLM_MODELS_API_URL}?${new URLSearchParams({ provider: llm.provider, model: llm.model })}`;
  let response: Response;
  try {
    response = await fetch(url);
  } catch (err: unknown) {
    throw new Error(`Failed to connect to LLM service at ${env.LLM_MODELS_API_URL}: ${getErrorMessage(err)}.`);
  }
  if (!response.ok) {
    throw await toServiceError(response);
  }
  return z.strictObject({ outputTokenLimit: z.int().positive() }).parse(await response.json()).outputTokenLimit;
}
