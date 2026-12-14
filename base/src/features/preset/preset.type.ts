import { z } from 'zod';

import { type LanguageCode, SUPPORTED_LANGUAGES } from '../../types/language';

export const WordDefinitionPresetBodySchema = z.array(
  z.object({
    word: z.string().trim().min(1),
    definitions: z.array(
      z.union([
        z.string().trim().min(1),
        z.object({
          text: z.string().trim().min(1),
          translation: z.string().trim().optional(),
          translations: z.record(z.string(), z.string()).optional(),
          tags: z.array(z.string()).optional(),
          levels: z.array(z.string()).optional(),
        })
      ])
    ).min(1),
  })
);

export type WordDefinitionPresetBody = z.infer<typeof WordDefinitionPresetBodySchema>;

export const LLM_PROVIDERS = ['mistral', 'gemini', 'mock'] as const;
export const DEFINER_APPS = ['mistral', 'gemini', 'mock', 'freedictionary', 'llm'] as const;
export const TRANSLATOR_APPS = ['googletranslate', 'mock', 'laratranslate', 'llm', 'mistral', 'gemini'] as const;

export type DefinerApp = (typeof DEFINER_APPS)[number];
export type TranslatorApp = (typeof TRANSLATOR_APPS)[number];

export const LlmSpecSchema = z.object({
  provider: z.enum(LLM_PROVIDERS),
  model: z.string().trim().min(1),
});

export type LlmSpec = z.infer<typeof LlmSpecSchema>;

/** "flex": Gemini Flex inference — half price, minutes of latency. Other providers have no Flex. */
export type ServiceTier = 'standard' | 'flex';

/** An LLM stage the base service calls itself, with the tier it is called at. */
export interface LlmCall extends LlmSpec {
  serviceTier: ServiceTier;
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
  definer: { app: DefinerApp; llm?: LlmSpec };
  translator: { app: TranslatorApp; llm?: LlmSpec };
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
  type: z.string().trim().min(1),
  body: z.unknown(),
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
  type: z.string().trim().min(1).optional(),
  body: z.unknown().optional(),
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
