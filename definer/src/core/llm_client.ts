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

/** One request to the LLM service, as it travels through the job queue. */
export interface LlmRequest {
  serviceUrl: string;
  prompt: string;
  jsonSchema: Record<string, unknown>;
  llm: LlmTarget;
}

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

/** Sends one request to the LLM service at the standard tier and returns the raw answer. */
export async function requestLlmService(request: LlmRequest): Promise<unknown> {
  const response = await fetch(request.serviceUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt: request.prompt,
      provider: request.llm.provider,
      model: request.llm.model,
      jsonSchema: request.jsonSchema,
      serviceTier: 'standard',
    }),
  });

  if (!response.ok) {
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
    throw rejected ? new LlmRequestRejectedError(message) : new Error(message);
  }

  return z.strictObject({ data: z.unknown() }).parse(await response.json()).data;
}

/** An AskLlm that calls the LLM service right away, without the job queue: for tests and dev scripts. */
export function directLlm(serviceUrl: string): AskLlm {
  return async (schema, prompt, llm) =>
    schema.parse(await requestLlmService({ serviceUrl, prompt, jsonSchema: toStrictJsonSchema(schema), llm }));
}
