import { z } from 'zod';
import { SUPPORTED_LANGUAGES } from '../types/language';

/** HTTP contract of the Definer service. Requests with unknown keys are rejected. */

const LlmOverrideSchema = z.strictObject({
  provider: z.enum(['mistral', 'gemini', 'mock'] as const),
  model: z.string().min(1),
});

/**
 * POST /api/v1/define → `{ definitions }`: one list of definitions per text, in the order of `texts`.
 * `llm` is the caller's LLM for this request, or null to use this service's env LLM.
 */
export const DefineRequestSchema = z.strictObject({
  language: z.enum(SUPPORTED_LANGUAGES),
  texts: z.array(z.string().min(1)).min(1),
  definerApp: z.enum(['mistral', 'gemini', 'mock', 'freedictionary', 'llm'] as const),
  llm: LlmOverrideSchema.nullable(),
  // How the LLM is asked: "standard", "flex" (Gemini Flex: half price, minutes of latency; other
  // providers run at standard) or "batch" (provider batch jobs; the answer comes when they finish)
  llmMode: z.enum(['standard', 'flex', 'batch'] as const),
});

/** One definition, as the Definer answers it; matches `DefinitionItem`. */
export const DefinitionItemSchema = z.strictObject({
  text: z.string(),
  tags: z.array(z.string()),
  partOfSpeech: z.string().nullable(),
  levels: z.array(z.string()),
});
