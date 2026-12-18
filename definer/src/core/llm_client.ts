import { Agent, fetch as undiciFetch } from 'undici';
import { z } from 'zod';

/**
 * Typed client of the LLM service. Every answer is described by a zod schema: the strict JSON
 * Schema sent to the service is generated from it, and the answer is parsed with it. The service
 * itself checks the answer against that JSON Schema before returning it.
 */

export interface LlmTarget {
  provider: 'mistral' | 'gemini' | 'mock';
  model: string;
}

/** standard: answered right away; flex: Gemini Flex inference (half price, minutes of latency). */
export type ServiceTier = 'standard' | 'flex';

/** Only Gemini has Flex inference; other providers are asked at the standard tier. */
export function tierFor(llm: LlmTarget, tier: ServiceTier): ServiceTier {
  return tier === 'flex' && llm.provider === 'gemini' ? 'flex' : 'standard';
}

/** One request to the LLM service, as it travels through the job queue. */
export interface LlmRequest {
  serviceUrl: string;
  prompt: string;
  jsonSchema: Record<string, unknown>;
  llm: LlmTarget;
  serviceTier: ServiceTier;
}

/**
 * A Flex request may queue for ~15 minutes and be retried by the LLM service, longer than fetch
 * waits for response headers by default; the LLM service bounds how long it takes.
 */
const flexAgent = new Agent({ headersTimeout: 0, bodyTimeout: 0 });

/** Asks the model and returns its answer parsed with `schema`. Adapters get one of these instead of calling HTTP. */
export type AskLlm = <T extends z.ZodType>(schema: T, prompt: string, llm: LlmTarget) => Promise<z.output<T>>;

const LlmErrorBodySchema = z.strictObject({
  error: z.enum(['INVALID_REQUEST', 'NOT_CONFIGURED', 'OUTPUT_TRUNCATED', 'INVALID_OUTPUT', 'INTERNAL']),
  message: z.string(),
});

/** The LLM service refused the request itself: sending it again cannot help. */
export class LlmRequestRejectedError extends Error {}

/**
 * The strict JSON Schema of a zod schema. Answer schemas are built from `z.strictObject` with
 * no optional keys, so every object comes out with all properties required and
 * `additionalProperties: false`; the LLM service rejects anything else.
 */
export function toStrictJsonSchema(schema: z.ZodType): Record<string, unknown> {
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
 * The error the LLM service answered with: LlmRequestRejectedError when it refused the request
 * itself, a plain Error otherwise.
 */
export async function toServiceError(response: { status: number; text(): Promise<string> }): Promise<Error> {
  const text = await response.text();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    body = undefined;
  }
  const parsed = LlmErrorBodySchema.safeParse(body);
  const message = parsed.success
    ? `LLM service error (${response.status} ${parsed.data.error}): ${parsed.data.message}`
    : `LLM service error (${response.status}): ${text}`;
  const rejected = parsed.success && (parsed.data.error === 'INVALID_REQUEST' || parsed.data.error === 'NOT_CONFIGURED');
  return rejected ? new LlmRequestRejectedError(message) : new Error(message);
}

/** Sends one request to the LLM service at its tier and returns the raw answer. */
export async function requestLlmService(request: LlmRequest): Promise<unknown> {
  const init = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt: request.prompt,
      provider: request.llm.provider,
      model: request.llm.model,
      jsonSchema: request.jsonSchema,
      serviceTier: request.serviceTier,
    }),
  };
  const response =
    request.serviceTier === 'flex'
      ? await undiciFetch(request.serviceUrl, { ...init, dispatcher: flexAgent })
      : await fetch(request.serviceUrl, init);

  if (!response.ok) {
    throw await toServiceError(response);
  }

  return z.strictObject({ data: z.unknown() }).parse(await response.json()).data;
}

/** An AskLlm that calls the LLM service right away, without the job queue: for tests and dev scripts. */
export function directLlm(serviceUrl: string, tier: ServiceTier): AskLlm {
  return async (schema, prompt, llm) =>
    schema.parse(
      await requestLlmService({ serviceUrl, prompt, jsonSchema: toStrictJsonSchema(schema), llm, serviceTier: tierFor(llm, tier) })
    );
}
