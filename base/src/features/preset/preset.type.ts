import { z } from 'zod';
import { DEFINER_APPS, type DefinerApp, type DefinerCall } from '../../core/definer_client';
import { LLM_PROVIDERS, type ServiceTier } from '../../core/llm_client';
import { TRANSLATOR_APPS, type TranslatorApp, type TranslatorCall } from '../../core/translator_client';
import { type LanguageCode, SUPPORTED_LANGUAGES } from '../../types/language';

/**
 * One definition of a preset word: translations keyed by lowercase language code, and the
 * usage tags (lowercase) and CEFR levels (uppercase) the presets page filters by; [] when unknown.
 * `images` holds the ids of the Image rows found for it when the preset was made; [] when the
 * search found no fitting photo. Without `images` the pictures were never searched for, so each
 * learner who adds the definition gets a search of their own.
 */
export const PresetDefinitionSchema = z.strictObject({
  text: z.string().min(1),
  translations: z.record(z.string(), z.string().min(1)),
  tags: z.array(z.string().min(1)),
  levels: z.array(z.string().min(1)),
  images: z.array(z.int().positive()).optional(),
});
export type PresetDefItem = z.infer<typeof PresetDefinitionSchema>;

/** One word of a preset: lowercase, with at least one definition. */
export const PresetWordSchema = z.strictObject({
  word: z
    .string()
    .min(1)
    .refine((word) => word === word.toLowerCase(), 'must be lowercase'),
  definitions: z.array(PresetDefinitionSchema).min(1),
});
export type PresetWordItem = z.infer<typeof PresetWordSchema>;

/**
 * The body of a word-definition preset, the only format stored (see the
 * 20261217150000_normalize_preset_body migration, which converted older bodies).
 */
export const WordDefinitionPresetBodySchema = z.array(PresetWordSchema);
export type WordDefinitionPresetBody = z.infer<typeof WordDefinitionPresetBodySchema>;

export { DEFINER_APPS, type DefinerApp, LLM_PROVIDERS, TRANSLATOR_APPS, type TranslatorApp };

export const LlmSpecSchema = z.object({
  provider: z.enum(LLM_PROVIDERS),
  model: z.string().trim().min(1),
});

export type LlmSpec = z.infer<typeof LlmSpecSchema>;

export type { ServiceTier };

/** An LLM stage the base service calls itself, with the tier it is called at and whether through batch jobs. */
export interface LlmCall extends LlmSpec {
  serviceTier: ServiceTier;
  /** Asked through provider batch jobs instead of right away. */
  batch: boolean;
}

/** How many definitions a word gets; `count` on the CLI sets both bounds. */
export interface DefinitionsCount {
  min?: number;
  max?: number;
}

export function describeDefinitionsCount(definitions: DefinitionsCount | undefined): string | undefined {
  const min = definitions?.min;
  const max = definitions?.max;
  if (min !== undefined && max !== undefined) {
    return min === max ? `exactly ${min}` : `between ${min} and ${max}`;
  }
  if (min !== undefined) return `at least ${min}`;
  if (max !== undefined) return `at most ${max}`;
  return undefined;
}

/**
 * Parses "provider:model" (e.g. "gemini:gemini-2.5-flash"). Only the first ":" separates
 * the provider, so model names may contain colons themselves.
 */
export function parseLlmSpec(raw: string): LlmSpec {
  const separatorIdx = raw.indexOf(':');
  if (separatorIdx <= 0) {
    throw new Error(`Invalid LLM spec "${raw}": expected "<provider>:<model>", e.g. "gemini:gemini-2.5-flash".`);
  }
  const parsed = LlmSpecSchema.safeParse({
    provider: raw.slice(0, separatorIdx).trim().toLowerCase(),
    model: raw.slice(separatorIdx + 1),
  });
  if (!parsed.success) {
    throw new Error(
      `Invalid LLM spec "${raw}": provider must be one of ${LLM_PROVIDERS.join(', ')} and model must not be empty.`
    );
  }
  return parsed.data;
}

export function formatLlmSpec(spec: LlmSpec): string {
  return `${spec.provider}:${spec.model}`;
}

/**
 * Which service/LLM handles each stage of preset generation.
 * - words: list of words (pipeline mode)
 * - filter: filtering/masking of dictionary definitions (pipeline mode)
 * - definer: LLM the Definer service uses (for LLM-based definer apps and level tagging)
 * - translator: LLM the Translator service uses (for LLM-based translator apps)
 * - dictionary: whole dictionary in one request (single-request mode)
 */
export interface PresetGenerationServices {
  words: LlmCall;
  filter: LlmCall;
  dictionary: LlmCall;
  definer: DefinerCall;
  translator: TranslatorCall;
}

/** What the caller may override; anything left out comes from the service env. */
export interface PresetGenerationOverrides {
  llm?: LlmSpec;
  wordsLlm?: LlmSpec;
  filterLlm?: LlmSpec;
  dictionaryLlm?: LlmSpec;
  definerApp?: DefinerApp;
  definerLlm?: LlmSpec;
  translatorApp?: TranslatorApp;
  translatorLlm?: LlmSpec;
}

export type PresetGenerationMode = 'pipeline' | 'single-request';

export const CreatePresetSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(1000).optional().nullable(),
  for_language: z.enum(SUPPORTED_LANGUAGES).optional(),
  forLanguage: z.enum(SUPPORTED_LANGUAGES).optional(),
  type: z.literal('word-definition'),
  body: WordDefinitionPresetBodySchema,
}).refine(data => data.for_language || data.forLanguage, {
  message: 'for_language or forLanguage is required',
  path: ['for_language']
});

export type CreatePresetInput = z.infer<typeof CreatePresetSchema>;

export const UpdatePresetSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(1000).optional().nullable(),
  for_language: z.enum(SUPPORTED_LANGUAGES).optional(),
  forLanguage: z.enum(SUPPORTED_LANGUAGES).optional(),
  type: z.literal('word-definition').optional(),
  body: WordDefinitionPresetBodySchema.optional(),
});

export type UpdatePresetInput = z.infer<typeof UpdatePresetSchema>;

export const ApplyPresetSchema = z.object({
  dictionaryId: z.number().int().positive(),
  presetId: z.number().int().positive(),
});

export type ApplyPresetInput = z.infer<typeof ApplyPresetSchema>;

export interface PresetDto {
  id: number;
  title: string;
  description: string | null;
  for_language: LanguageCode;
  forLanguage: LanguageCode;
  type: string;
  body: unknown;
  createdAt: string;
  updatedAt: string;
}
