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

const LlmErrorBodySchema = z.strictObject({
  error: z.enum(['INVALID_REQUEST', 'NOT_CONFIGURED', 'OUTPUT_TRUNCATED', 'INVALID_OUTPUT', 'INTERNAL']),
  message: z.string(),
});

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

/** Asks the model and returns its answer parsed with `schema`. Adapters get one of these instead of calling HTTP. */
export type AskLlm = <T extends z.ZodType>(schema: T, prompt: string, llm: LlmTarget) => Promise<z.output<T>>;

/** standard: answered right away; flex: Gemini Flex inference (half price, minutes of latency). */
export type ServiceTier = 'standard' | 'flex';

/** Only Gemini has Flex inference; other providers are asked at the standard tier. */
export function tierFor(llm: LlmTarget, tier: ServiceTier): ServiceTier {
  return tier === 'flex' && llm.provider === 'gemini' ? 'flex' : 'standard';
}

/**
 * A Flex request may queue for ~15 minutes and be retried by the LLM service, longer than fetch
 * waits for response headers by default; the LLM service bounds how long it takes.
 */
const flexAgent = new Agent({ headersTimeout: 0, bodyTimeout: 0 });

/** The error the LLM service answered with, as an Error with its code and message. */
export async function toServiceError(response: { status: number; text(): Promise<string> }): Promise<Error> {
  const text = await response.text();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    body = undefined;
  }
  const parsed = LlmErrorBodySchema.safeParse(body);
  return new Error(
    parsed.success
      ? `LLM service error (${response.status} ${parsed.data.error}): ${parsed.data.message}`
      : `LLM service error (${response.status}): ${text}`
  );
}

/** Asks the model at the given tier and returns its answer, parsed with `schema`. */
export async function generateStructured<T extends z.ZodType>(
  serviceUrl: string,
  schema: T,
  prompt: string,
  llm: LlmTarget,
  tier: ServiceTier
): Promise<z.output<T>> {
  const serviceTier = tierFor(llm, tier);
  const request = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt,
      provider: llm.provider,
      model: llm.model,
      jsonSchema: toStrictJsonSchema(schema),
      serviceTier,
    }),
  };
  const response =
    serviceTier === 'flex'
      ? await undiciFetch(serviceUrl, { ...request, dispatcher: flexAgent })
      : await fetch(serviceUrl, request);

  if (!response.ok) {
    throw await toServiceError(response);
  }

  const body = z.strictObject({ data: z.unknown() }).parse(await response.json());
  return schema.parse(body.data);
}

/** An AskLlm that calls the generate endpoint of the LLM service at the given tier. */
export function directLlm(serviceUrl: string, tier: ServiceTier): AskLlm {
  return (schema, prompt, llm) => generateStructured(serviceUrl, schema, prompt, llm, tier);
}
