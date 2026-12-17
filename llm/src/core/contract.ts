import { z } from 'zod';
import { findStrictSchemaViolations, LLM_PROVIDERS, SERVICE_TIERS } from './ILLMProvider';

/** HTTP contract of the LLM service. Requests with unknown keys are rejected. */

export const ProviderSchema = z.enum(LLM_PROVIDERS);

const StrictJsonSchemaSchema = z.record(z.string(), z.unknown()).superRefine((schema, ctx) => {
  for (const violation of findStrictSchemaViolations(schema)) {
    ctx.addIssue({ code: 'custom', message: `jsonSchema is not strict: ${violation}` });
  }
});

/** POST /api/v1/generate → `{ data }`, where data matches `jsonSchema`. */
export const GenerateRequestSchema = z.strictObject({
  prompt: z.string().min(1),
  provider: ProviderSchema,
  model: z.string().min(1),
  jsonSchema: StrictJsonSchemaSchema,
  serviceTier: z.enum(SERVICE_TIERS),
});

/** POST /api/v1/batches → `{ id }`. */
export const CreateBatchRequestSchema = z.strictObject({
  provider: ProviderSchema,
  model: z.string().min(1),
  requests: z
    .array(
      z.strictObject({
        prompt: z.string().min(1),
        jsonSchema: StrictJsonSchemaSchema,
      })
    )
    .min(1),
});

/** GET /api/v1/batches/:id?provider= → BatchStatus. */
export const BatchStatusQuerySchema = z.strictObject({
  provider: ProviderSchema,
});

/** GET /api/v1/models?provider=&model= → ModelInfo. */
export const ModelInfoQuerySchema = z.strictObject({
  provider: ProviderSchema,
  model: z.string().min(1),
});

/** Error body of every failed request: `error` is a stable code, `message` explains it. */
export type ErrorCode = 'INVALID_REQUEST' | 'NOT_CONFIGURED' | 'OUTPUT_TRUNCATED' | 'INVALID_OUTPUT' | 'INTERNAL';
