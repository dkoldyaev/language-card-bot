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
  error: z.enum(['INVALID_REQUEST', 'OUTPUT_TRUNCATED', 'INVALID_OUTPUT', 'INTERNAL']),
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

/** Asks the model at the standard tier and returns its answer, parsed with `schema`. */
export async function generateStructured<T extends z.ZodType>(
  serviceUrl: string,
  schema: T,
  prompt: string,
  llm: LlmTarget
): Promise<z.output<T>> {
  const response = await fetch(serviceUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt,
      provider: llm.provider,
      model: llm.model,
      jsonSchema: toStrictJsonSchema(schema),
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
    throw new Error(
      parsed.success
        ? `LLM service error (${response.status} ${parsed.data.error}): ${parsed.data.message}`
        : `LLM service error (${response.status}): ${text}`
    );
  }

  const body = z.strictObject({ data: z.unknown() }).parse(await response.json());
  return schema.parse(body.data);
}
