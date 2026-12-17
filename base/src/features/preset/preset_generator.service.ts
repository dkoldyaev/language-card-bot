import type { Preset, Prisma } from '@prisma/client';
import { Agent, fetch as undiciFetch } from 'undici';
import { env } from '../../core/env';
import { prisma } from '../../prisma';
import { type LanguageCode, SUPPORTED_LANGUAGES } from '../../types/language';
import { formatPreset, invalidatePresetsCache } from './preset.service';
import {
  type DefinitionsCount,
  describeDefinitionsCount,
  formatLlmSpec,
  type LlmCall,
  type LlmSpec,
  type PresetDto,
  type PresetGenerationOverrides,
  type PresetGenerationServices,
  WordDefinitionPresetBodySchema,
} from './preset.type';

interface LlmApiResponse {
  data?: unknown;
  error?: string;
  message?: string;
}

interface DefinerApiResponse {
  definitions?: Array<string | { text: string }>;
  error?: string;
}

interface DefinerBatchApiResponse {
  definitions?: Array<Array<string | { text: string }>>;
  error?: string;
}

interface TranslatorApiResponse {
  translations?: string[];
  error?: string;
}

export type DefinerService = PresetGenerationServices['definer'];
export type TranslatorService = PresetGenerationServices['translator'];

export interface GeneratePresetOptions {
  language: LanguageCode;
  presetId?: number;
  wordsCount?: number;
  levels?: string[];
  theme?: string;
  title?: string;
  description?: string;
  excludedWords?: string[] | Set<string>;
  translationLanguages?: string[];
  /** Ask the LLM for the whole dictionary (words + definitions + translations) in one request. */
  singleRequest?: boolean;
  /** Per-stage LLM/service choice; stages left out use this service's env. */
  services?: PresetGenerationOverrides;
  /** How many definitions each word gets. In single-request mode an upper bound is required. */
  definitions?: DefinitionsCount;
  /** Call Gemini stages at the Flex tier (half price, minutes of latency). Ignored for other providers. */
  flex?: boolean;
  /** Single-request mode: send all requests of a round as one provider batch job (half price, slow). */
  batch?: boolean;
  onProgress?: (message: string) => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Resolves every stage to a concrete LLM/service. Precedence: stage-specific override,
 * then the common `llm` override, then this service's env (LLM_PROVIDER/LLM_MODEL,
 * DEFINER_APP_TYPE, TRANSLATOR_APP_TYPE). The Definer/Translator LLM is sent only when
 * overridden; otherwise those services use the LLM from their own env.
 */
export function resolvePresetServices(
  overrides: PresetGenerationOverrides | undefined,
  flex: boolean
): PresetGenerationServices {
  const o = overrides ?? {};
  const common: LlmSpec = o.llm ?? { provider: env.LLM_PROVIDER, model: env.LLM_MODEL };
  // Only Gemini has Flex inference; other providers are always called at the standard tier
  const call = (spec: LlmSpec): LlmCall => ({
    ...spec,
    serviceTier: flex && spec.provider === 'gemini' ? 'flex' : 'standard',
  });
  return {
    words: call(o.wordsLlm ?? common),
    filter: call(o.filterLlm ?? common),
    dictionary: call(o.dictionaryLlm ?? common),
    definer: { app: o.definerApp ?? env.DEFINER_APP_TYPE, llm: o.definerLlm ?? o.llm },
    translator: { app: o.translatorApp ?? env.TRANSLATOR_APP_TYPE, llm: o.translatorLlm ?? o.llm },
  };
}

/** The LLM stages the base service calls itself in the given mode. */
function baseLlmStages(services: PresetGenerationServices, singleRequest: boolean): Array<[string, LlmCall]> {
  return singleRequest
    ? [['dictionary', services.dictionary]]
    : [
        ['words', services.words],
        ['filter', services.filter],
      ];
}

export function describePresetServices(
  services: PresetGenerationServices,
  singleRequest: boolean,
  batch: boolean
): string[] {
  const serviceLlm = (llm: LlmSpec | undefined) => (llm ? formatLlmSpec(llm) : "service's own env");
  const withTier = (llm: LlmCall) => `${formatLlmSpec(llm)} [${batch ? 'batch' : llm.serviceTier}]`;
  const translator = `${services.translator.app}, llm: ${serviceLlm(services.translator.llm)} [standard]`;
  if (singleRequest) {
    return [
      `dictionary: ${withTier(services.dictionary)} (words + definitions + translations in one request)`,
      `translator: ${translator} (only for existing preset definitions that lack translations)`,
    ];
  }
  return [
    `words:      ${withTier(services.words)}`,
    `definer:    ${services.definer.app}, llm: ${serviceLlm(services.definer.llm)} [standard]`,
    `filter:     ${withTier(services.filter)}`,
    `translator: ${translator}`,
  ];
}

/** Warnings for stages where Flex was asked for but the provider has none (Mistral). */
export function flexWarnings(services: PresetGenerationServices, singleRequest: boolean, flex: boolean): string[] {
  if (!flex) return [];
  return baseLlmStages(services, singleRequest)
    .filter(([, llm]) => llm.provider === 'mistral')
    .map(
      ([stage, llm]) =>
        `Flex inference is not available for Mistral: the ${stage} stage (${formatLlmSpec(llm)}) runs at the standard tier and price.`
    );
}

/**
 * Agent for calls to the LLM service. Node's fetch gives up after 5 minutes without response
 * headers, but a Gemini Flex request may queue for ~15 minutes and be retried by the LLM service.
 */
const llmAgent = new Agent({ headersTimeout: env.LLM_API_TIMEOUT_MS, bodyTimeout: env.LLM_API_TIMEOUT_MS });

export async function callLlmGenerate(prompt: string, jsonFormat: unknown, llm: LlmCall): Promise<unknown> {
  let response: Awaited<ReturnType<typeof undiciFetch>>;
  try {
    response = await undiciFetch(env.LLM_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt,
        provider: llm.provider,
        model: llm.model,
        jsonFormat,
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
    const errorText = await response.text();
    if (response.status === 422 && errorText.includes('OUTPUT_TRUNCATED')) {
      throw new Error(
        `The LLM response was cut off at the output token limit of ${formatLlmSpec(llm)}, so it was lost. Ask for fewer words or definitions per request. (${errorText})`
      );
    }
    throw new Error(`LLM API error (${response.status}): ${errorText}`);
  }

  const json = (await response.json()) as LlmApiResponse;
  if (json.error) {
    throw new Error(`LLM API returned error: ${json.message || json.error}`);
  }
  return json.data;
}

export type BatchRequestResult = { data: unknown } | { error: string };

export type BatchJobStatus =
  | { state: 'running' }
  | { state: 'succeeded'; results: BatchRequestResult[] }
  | { state: 'failed'; error: string };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Status checks of a running batch job that may fail in a row before the command gives up. */
export const MAX_CONSECUTIVE_BATCH_STATUS_ERRORS = 10;

/** Submits the requests as one provider batch job via the LLM service and returns its job ID. */
export async function createLlmBatch(llm: LlmSpec, requests: LlmRequest[]): Promise<string> {
  let created: Response;
  try {
    created = await fetch(env.LLM_BATCHES_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: llm.provider, model: llm.model, requests }),
    });
  } catch (err: unknown) {
    throw new Error(`Failed to connect to LLM service at ${env.LLM_BATCHES_API_URL}: ${getErrorMessage(err)}.`);
  }
  if (!created.ok) {
    throw new Error(`LLM batch creation failed for ${formatLlmSpec(llm)} (${created.status}): ${await created.text()}`);
  }
  const { id } = (await created.json()) as { id: string };
  return id;
}

/** Checks the current status of a submitted provider batch job via the LLM service. */
export async function getLlmBatchStatus(llm: LlmSpec, id: string): Promise<BatchJobStatus> {
  const statusUrl = `${env.LLM_BATCHES_API_URL}/${encodeURIComponent(id)}?${new URLSearchParams({ provider: llm.provider })}`;
  let response: Response;
  try {
    response = await fetch(statusUrl);
  } catch (err: unknown) {
    throw new Error(getErrorMessage(err));
  }
  if (!response.ok) {
    throw new Error(`(${response.status}) ${await response.text()}`);
  }
  return (await response.json()) as BatchJobStatus;
}

/**
 * Runs the requests as one batch job of the provider (half price; may take up to ~24 h) and
 * waits for it, polling every LLM_BATCH_POLL_INTERVAL_MS. Results follow the request order.
 */
export async function runLlmBatch(
  llm: LlmSpec,
  requests: LlmRequest[],
  log: (message: string) => void
): Promise<BatchRequestResult[]> {
  const id = await createLlmBatch(llm, requests);
  const startedAt = Date.now();
  log(`Batch job ${id} with ${requests.length} request(s) submitted to ${formatLlmSpec(llm)}; waiting for it...`);

  let consecutiveErrors = 0;
  for (;;) {
    await sleep(env.LLM_BATCH_POLL_INTERVAL_MS);
    // The job keeps running at the provider: a failed status check (provider hiccup, network) is retried
    let status: BatchJobStatus | undefined;
    let checkError: string;
    try {
      status = await getLlmBatchStatus(llm, id);
      checkError = '';
    } catch (err: unknown) {
      checkError = getErrorMessage(err);
    }
    if (!status) {
      consecutiveErrors++;
      if (consecutiveErrors >= MAX_CONSECUTIVE_BATCH_STATUS_ERRORS) {
        throw new Error(
          `LLM batch status for ${id} failed ${consecutiveErrors} times in a row; the job may still be running at the provider. Last error: ${checkError}`
        );
      }
      log(`Batch job ${id} status check failed (${consecutiveErrors}/${MAX_CONSECUTIVE_BATCH_STATUS_ERRORS}), retrying: ${checkError}`);
      continue;
    }
    consecutiveErrors = 0;
    const minutes = Math.round((Date.now() - startedAt) / 60000);
    if (status.state === 'failed') {
      throw new Error(`LLM batch ${id} failed after ${minutes} min: ${status.error}`);
    }
    if (status.state === 'succeeded') {
      log(`Batch job ${id} finished after ${minutes} min.`);
      return status.results;
    }
    log(`Batch job ${id} still running (${minutes} min)...`);
  }
}

/** Most tokens the model may produce in one response, as reported by its provider. */
export async function fetchModelOutputTokenLimit(llm: LlmSpec): Promise<number> {
  const url = `${env.LLM_MODELS_API_URL}?${new URLSearchParams({ provider: llm.provider, model: llm.model })}`;
  let response: Response;
  try {
    response = await fetch(url);
  } catch (err: unknown) {
    throw new Error(`Failed to connect to LLM service at ${env.LLM_MODELS_API_URL}: ${getErrorMessage(err)}.`);
  }
  if (!response.ok) {
    throw new Error(`LLM model info error for ${formatLlmSpec(llm)} (${response.status}): ${await response.text()}`);
  }
  const json = (await response.json()) as { outputTokenLimit?: unknown };
  if (typeof json.outputTokenLimit !== 'number' || json.outputTokenLimit <= 0) {
    throw new Error(`LLM service reported no output token limit for ${formatLlmSpec(llm)}.`);
  }
  return json.outputTokenLimit;
}

/**
 * Rough output size of one dictionary entry, used only to split single-request generation
 * into requests that fit the model's output limit. Measured on Gemini tokenization: an
 * English definition is ~20 tokens and a translation ~27 (Cyrillic/CJK cost more than Latin),
 * plus the JSON keys and quotes around each.
 */
const ESTIMATED_TOKENS = { word: 15, definition: 30, translation: 35 } as const;
/** Share of the output limit a request is planned to fill: the estimate is rough, a cut-off response is lost. */
const OUTPUT_BUDGET_SHARE = 0.6;

export function estimateDictionaryTokensPerWord(maxDefinitions: number, translationLanguagesCount: number): number {
  return (
    ESTIMATED_TOKENS.word +
    maxDefinitions * (ESTIMATED_TOKENS.definition + translationLanguagesCount * ESTIMATED_TOKENS.translation)
  );
}

export interface DictionaryRequestPlan {
  tokensPerWord: number;
  outputTokenLimit: number;
  wordsPerRequest: number;
}

/** How many words one single-request call may ask for; throws when even one word does not fit. */
export function planDictionaryRequests(options: {
  maxDefinitions: number;
  translationLanguagesCount: number;
  outputTokenLimit: number;
  llm: LlmSpec;
}): DictionaryRequestPlan {
  const { maxDefinitions, translationLanguagesCount, outputTokenLimit, llm } = options;
  const tokensPerWord = estimateDictionaryTokensPerWord(maxDefinitions, translationLanguagesCount);
  const budget = Math.floor(outputTokenLimit * OUTPUT_BUDGET_SHARE);
  const wordsPerRequest = Math.floor(budget / tokensPerWord);
  if (wordsPerRequest < 1) {
    throw new Error(
      `One word with ${maxDefinitions} definition(s) translated into ${translationLanguagesCount} language(s) needs ~${tokensPerWord} output tokens, ` +
        `more than the ${budget} planned per request for ${formatLlmSpec(llm)} (output limit ${outputTokenLimit}). ` +
        'Lower --definitions-max-count or the number of --translation-language values.'
    );
  }
  return { tokensPerWord, outputTokenLimit, wordsPerRequest };
}

/**
 * Only the upper bound (`maxItems`) is placed into the JSON Schema.
 * `minItems` is intentionally kept at the prompt level only so that words naturally having fewer
 * distinct senses do not break strict structured-output validation or cause valid words to be dropped.
 */
function definitionsCountSchema(count: DefinitionsCount | undefined): { maxItems?: number } {
  return {
    ...(count?.max !== undefined ? { maxItems: count.max } : {}),
  };
}

/** Trims a word's definitions down to the maximum (non-empty definitions are kept even if below the prompt's target minimum). */
function applyDefinitionsCount<T>(definitions: T[], count: DefinitionsCount | undefined): T[] {
  return count?.max !== undefined ? definitions.slice(0, count.max) : definitions;
}

export async function fetchDefinitionsFromDefiner(
  text: string,
  language: string,
  definer: DefinerService
): Promise<string[]> {
  let response: Response;
  try {
    response = await fetch(env.DEFINER_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        language,
        text,
        texts: [text],
        definerApp: definer.app,
        llm: definer.llm,
      }),
    });
  } catch (err: unknown) {
    throw new Error(
      `Failed to connect to Definer service at ${env.DEFINER_API_URL}: ${getErrorMessage(err)}. Please verify that the Definer service is running and accessible.`
    );
  }

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Definer API error (${response.status}): ${errorText}`);
  }

  const json = (await response.json()) as DefinerBatchApiResponse & DefinerApiResponse;
  const rawDefs = json.definitions || [];
  if (Array.isArray(rawDefs) && rawDefs.length > 0 && Array.isArray(rawDefs[0])) {
    return (rawDefs[0] as Array<string | { text: string }>).map((d) =>
      typeof d === 'string' ? d : d.text
    );
  }
  return (rawDefs as Array<string | { text: string }>).map((d) =>
    typeof d === 'string' ? d : d.text
  );
}

export async function fetchDefinitionsBatchFromDefiner(
  texts: string[],
  language: string,
  definer: DefinerService
): Promise<string[][]> {
  if (texts.length === 0) return [];

  let response: Response;
  try {
    response = await fetch(env.DEFINER_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        language,
        texts,
        definerApp: definer.app,
        llm: definer.llm,
      }),
    });
  } catch (err: unknown) {
    throw new Error(
      `Failed to connect to Definer service at ${env.DEFINER_API_URL}: ${getErrorMessage(err)}. Please verify that the Definer service is running and accessible.`
    );
  }

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Definer API error (${response.status}): ${errorText}`);
  }

  const json = (await response.json()) as DefinerBatchApiResponse & DefinerApiResponse;
  const rawDefs = json.definitions || [];

  // Check if response is batch (array of arrays) or single (array of strings/objects)
  const isBatchResponse = Array.isArray(rawDefs) && rawDefs.length > 0 && Array.isArray(rawDefs[0]);

  if (isBatchResponse) {
    const rawDefsBatch = rawDefs as Array<Array<string | { text: string }>>;
    return texts.map((_, idx) => {
      const list = rawDefsBatch[idx] || [];
      return list.map((d) => (typeof d === 'string' ? d : d.text));
    });
  }

  // Fallback if definer returns flat array (e.g. for single word or legacy mock)
  const flatDefs = (rawDefs as Array<string | { text: string }>).map((d) =>
    typeof d === 'string' ? d : d.text
  );
  if (texts.length === 1) {
    return [flatDefs];
  }
  return texts.map(() => flatDefs);
}

export async function fetchTranslationsFromTranslator(options: {
  texts: string[];
  sourceLanguage: LanguageCode;
  targetLanguage: LanguageCode;
  translator: TranslatorService;
}): Promise<string[]> {
  const { texts, sourceLanguage, targetLanguage, translator } = options;
  if (texts.length === 0) return [];

  let response: Response;
  try {
    response = await fetch(env.TRANSLATOR_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceLanguage,
        targetLanguage,
        texts,
        translatorApp: translator.app,
        llm: translator.llm,
      }),
    });
  } catch (err: unknown) {
    throw new Error(
      `Failed to connect to Translator service at ${env.TRANSLATOR_API_URL}: ${getErrorMessage(err)}. Please verify that the Translator service is running and accessible.`
    );
  }

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Translator API error (${response.status}): ${errorText}`);
  }

  const json = (await response.json()) as TranslatorApiResponse;
  if (!Array.isArray(json.translations) || json.translations.length !== texts.length) {
    throw new Error(
      `Translator API returned mismatched translations count: expected ${texts.length}, got ${json.translations?.length}`
    );
  }

  return json.translations;
}

/** The part of a word-list prompt that says which words to pick: language, count, level, theme. */
function describeWordSelection(options: { language: string; level?: string; theme?: string; count: number }): string {
  const { language, level, theme, count } = options;
  if (level && theme) {
    return `exactly ${count} unique words in language "${language}" related to the theme/topic "${theme}" strictly for CEFR proficiency level "${level}". Only include words that specifically belong to level "${level}". Do NOT include words from lower levels or higher levels.`;
  }
  if (level) {
    return `exactly ${count} unique words in language "${language}" strictly for CEFR proficiency level "${level}". Only include words that specifically belong to level "${level}". Do NOT include words from lower levels (such as A1, A2, B1) or higher levels (such as C1, C2).`;
  }
  if (theme) {
    return `exactly ${count} common unique words in language "${language}" related to the theme/topic "${theme}".`;
  }
  return `exactly ${count} common unique words in language "${language}".`;
}

/**
 * Words the LLM must not return. Words of the preset being updated are all listed: they are
 * what the preset already has. Other excluded words (from this run or earlier presets of the
 * same CLI run) are capped to the most recent 100 to keep the prompt small.
 */
function describeExcludedWords(excludedWords: string[], presetWords: string[]): string {
  const presetSet = new Set(presetWords);
  const recentExcluded = excludedWords.filter((w) => !presetSet.has(w)).slice(-100);
  const all = [...presetWords, ...recentExcluded];
  if (all.length === 0) return '';
  return ` Do not include any of the following words: ${all.join(', ')}.`;
}

export async function fetchWordsFromLLM(options: {
  language: string;
  level?: string;
  theme?: string;
  count: number;
  excludedWords?: string[];
  /** Words already in the preset being updated; all of them are excluded. */
  presetWords?: string[];
  llm: LlmCall;
}): Promise<string[]> {
  const { excludedWords = [], presetWords = [], llm } = options;

  let prompt = `Generate a list of ${describeWordSelection(options)}`;
  prompt += describeExcludedWords(excludedWords, presetWords);
  prompt += ' Return only words as lowercase strings.';

  const jsonFormat = {
    type: 'object',
    properties: {
      words: {
        type: 'array',
        items: { type: 'string' },
        description: 'List of words',
      },
    },
    required: ['words'],
    additionalProperties: false,
  };

  const data = await callLlmGenerate(prompt, jsonFormat, llm);
  const words = isRecord(data) && Array.isArray(data.words) ? data.words : [];

  return words
    .map((w: unknown) => String(w).trim().toLowerCase())
    .filter((w: string) => w.length > 0);
}

export interface WordDefinitionsItem {
  word: string;
  definitions: string[];
}

export interface FilterDefinitionsBatchOptions {
  language: string;
  items: WordDefinitionsItem[];
  level?: string;
  definitions?: DefinitionsCount;
  llm: LlmCall;
}

export interface FilteredWordResult {
  word: string;
  filteredDefinitions: string[];
}

/** Rejects empty definitions and ones that are just "***" / "a ***" with no descriptive content. */
function isInformativeDefinition(definition: string): boolean {
  if (definition.length === 0) return false;
  const stripped = definition
    .replace(/\*\*\*/g, '')
    .replace(/^(a|an|the|to)\s+/i, '')
    .replace(/[.,!?;:"'()\s]/g, '')
    .trim();
  return stripped.length > 0;
}

export async function filterDefinitionsBatchWithLLM(
  options: FilterDefinitionsBatchOptions
): Promise<FilteredWordResult[]> {
  const { language, items, level, definitions, llm } = options;
  const validItems = items.filter(
    (item) => item.definitions.length > 0 && item.word.trim().length > 0
  );
  if (validItems.length === 0) return [];

  // Chunk to avoid huge prompts and LLM timeouts / payload limit issues
  const CHUNK_SIZE = 5;
  const allResults: FilteredWordResult[] = [];

  for (let i = 0; i < validItems.length; i += CHUNK_SIZE) {
    const chunkItems = validItems.slice(i, i + CHUNK_SIZE);
    const chunkResults = await filterDefinitionsChunkWithLLM({
      language,
      items: chunkItems,
      level,
      definitions,
      llm,
    });
    allResults.push(...chunkResults);
  }

  return allResults;
}

const MASKING_RULES = (level: string | undefined) =>
  `Fix tautological or word-as-definition entries: Especially for beginner levels (such as A0 or A1), raw definitions from dictionaries often consist merely of the word itself (e.g. word "dog" -> definition "dog", word "yes" -> definition "yes"), a circular tautology, or a trivial phrase where masking the target word leaves only "***" (e.g. "***", "a ***", "to ***"). You MUST detect such unhelpful definitions and FIX them by rewriting them into simple, clear, informative explanations suitable for learners at level ${level ? `"${level}"` : 'of this course'}. Describe what the object, action, or concept is (e.g. for "dog", explain it is a common domestic animal that barks; for "cat", a small pet that meows; for "water", a clear liquid that people drink) using simple language.`;

const MASK_TARGET_WORD_RULE =
  'Mask the target word: In the text of each definition, you MUST replace any occurrence of that specific target word (case-insensitive, including compound expressions like "hot dog" -> "hot ***", inflections, and plurals) with three asterisks: "***". Do not reveal the target word itself in the definition text. A definition must NEVER be just "***" or contain only placeholder asterisks without an informative explanation.';

async function filterDefinitionsChunkWithLLM(
  options: FilterDefinitionsBatchOptions
): Promise<FilteredWordResult[]> {
  const { language, items: validItems, level, definitions, llm } = options;
  if (validItems.length === 0) return [];

  let prompt = `You are an expert language teacher and lexicographer.\n`;
  prompt += `Language: "${language}"\n`;
  if (level) {
    prompt += `Target CEFR proficiency level: strictly "${level}".\n`;
  }
  prompt += `evaluate the following definitions for the words:\n${JSON.stringify(validItems, null, 2)}\n\n`;
  prompt += `Tasks:\n`;
  if (level) {
    prompt += `1. Filter and verify suitability: For each word, keep definitions that strictly match CEFR level "${level}". Do NOT keep definitions belonging to lower levels (such as A1, A2, B1) or higher levels (such as C1, C2).\n`;
  } else {
    prompt += `1. Filter and verify suitability: For each word, keep valid, meaningful definitions for the target word.\n`;
  }
  prompt += `2. ${MASKING_RULES(level)}\n`;
  prompt += `3. ${MASK_TARGET_WORD_RULE}\n`;
  const definitionsCount = describeDefinitionsCount(definitions);
  if (definitionsCount) {
    prompt += `4. Every word MUST get ${definitionsCount} definition(s). Keep the most useful suitable ones; if fewer suitable ones remain, write additional definitions yourself for other senses of the word, following the same level and masking rules, until the word has ${definitionsCount}.\n`;
    prompt += `\nReturn a JSON object with a "results" array where each object has "word" and "filteredDefinitions" with ${definitionsCount} definition(s).`;
  } else {
    prompt += `\nReturn a JSON object with a "results" array where each object has "word" and "filteredDefinitions". If no definitions match for a word, return an empty array for that word.`;
  }

  const jsonFormat = {
    type: 'object',
    properties: {
      results: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            word: { type: 'string' },
            filteredDefinitions: {
              type: 'array',
              ...definitionsCountSchema(definitions),
              items: { type: 'string' },
              description: 'List of informative definitions strictly matching the level with the target word replaced by *** (must never be just "***")',
            },
          },
          required: ['word', 'filteredDefinitions'],
          additionalProperties: false,
        },
      },
    },
    required: ['results'],
    additionalProperties: false,
  };

  const data = await callLlmGenerate(prompt, jsonFormat, llm);

  let rawResults: unknown[] = [];
  if (isRecord(data) && Array.isArray(data.results)) {
    rawResults = data.results;
  } else if (isRecord(data) && Array.isArray(data.filteredDefinitions) && validItems.length === 1) {
    rawResults = [{ word: validItems[0].word, filteredDefinitions: data.filteredDefinitions }];
  } else if (isRecord(data) && Array.isArray(data.definitions) && validItems.length === 1) {
    rawResults = [{ word: validItems[0].word, filteredDefinitions: data.definitions }];
  }

  const resultMap = new Map<string, string[]>();
  for (const res of rawResults) {
    if (isRecord(res) && typeof res.word === 'string') {
      const defs = Array.isArray(res.filteredDefinitions)
        ? res.filteredDefinitions
        : Array.isArray(res.definitions)
        ? res.definitions
        : [];
      resultMap.set(
        res.word.trim().toLowerCase(),
        defs.map((d) => String(d ?? ''))
      );
    }
  }

  return validItems.map((item) => {
    const rawDefs = resultMap.get(item.word.trim().toLowerCase()) ?? [];

    const filteredDefinitions = rawDefs
      .map((d: unknown) => String(d ?? '').trim())
      .filter(isInformativeDefinition);

    return {
      word: item.word,
      filteredDefinitions,
    };
  });
}

export async function filterDefinitionsWithLLM(options: {
  language: string;
  word: string;
  definitions: string[];
  level?: string;
  llm: LlmCall;
}): Promise<string[]> {
  const { language, word, definitions, level, llm } = options;
  if (definitions.length === 0) return [];

  const results = await filterDefinitionsBatchWithLLM({
    language,
    level,
    items: [{ word, definitions }],
    llm,
  });

  return results[0]?.filteredDefinitions ?? [];
}

export interface PresetDefItem {
  text: string;
  translations: Record<string, string>;
}

export interface PresetWordItem {
  word: string;
  definitions: PresetDefItem[];
}

/**
 * Asks the LLM for a ready-made dictionary in one request: words with level-appropriate,
 * masked definitions and their translations into every target language. Every entry is
 * validated against WordDefinitionPresetBodySchema; entries that fail are dropped, and so
 * are definitions that are uninformative or miss a translation.
 */
export interface DictionaryRequestOptions {
  language: string;
  level?: string;
  theme?: string;
  count: number;
  excludedWords?: string[];
  /** Words already in the preset being updated; all of them are excluded. */
  presetWords?: string[];
  targetLanguages: string[];
  definitions?: DefinitionsCount;
}

export interface LlmRequest {
  prompt: string;
  jsonFormat: Record<string, unknown>;
}

export async function fetchDictionaryFromLLM(
  options: DictionaryRequestOptions & { llm: LlmCall; onDiscard?: (message: string) => void }
): Promise<PresetWordItem[]> {
  const { prompt, jsonFormat } = buildDictionaryRequest(options);
  const data = await callLlmGenerate(prompt, jsonFormat, options.llm);
  return parseDictionaryEntries(data, options, options.onDiscard ?? (() => {}));
}

export function buildDictionaryRequest(options: DictionaryRequestOptions): LlmRequest {
  const { language, level, targetLanguages, excludedWords = [], presetWords = [], definitions: definitionsCount } = options;
  const countText = describeDefinitionsCount(definitionsCount);

  let prompt = `You are an expert language teacher and lexicographer.\n`;
  prompt += `Build a learner's dictionary of ${describeWordSelection(options)}`;
  prompt += describeExcludedWords(excludedWords, presetWords);
  prompt += `\n\nFor each word:\n`;
  prompt += `1. Write the word itself in lowercase.\n`;
  const howMany = countText ? `${countText} definition(s)` : 'definitions';
  prompt += level
    ? `2. Give ${howMany} in language "${language}" for the senses of the word that strictly match CEFR level "${level}". Each definition must be written in simple language suitable for a "${level}" learner.\n`
    : `2. Give ${howMany} in language "${language}" for the most common senses of the word, written in simple language.\n`;
  prompt += `3. ${MASKING_RULES(level)}\n`;
  prompt += `4. ${MASK_TARGET_WORD_RULE}\n`;
  if (targetLanguages.length > 0) {
    prompt += `5. Translate every definition (keeping "***" in place of the target word) into each of these languages: ${targetLanguages.join(', ')}. Put them into "translations" keyed by language code.\n`;
  }

  const translationsSchema = {
    type: 'object',
    properties: Object.fromEntries(targetLanguages.map((lang) => [lang, { type: 'string' }])),
    required: targetLanguages,
    additionalProperties: false,
  };

  const jsonFormat = {
    type: 'object',
    properties: {
      words: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            word: { type: 'string' },
            definitions: {
              type: 'array',
              ...definitionsCountSchema(definitionsCount),
              items: {
                type: 'object',
                properties: {
                  text: {
                    type: 'string',
                    description: 'Informative definition with the target word replaced by *** (must never be just "***")',
                  },
                  translations: translationsSchema,
                },
                required: ['text', 'translations'],
                additionalProperties: false,
              },
            },
          },
          required: ['word', 'definitions'],
          additionalProperties: false,
        },
      },
    },
    required: ['words'],
    additionalProperties: false,
  };

  return { prompt, jsonFormat };
}

/** Validates the LLM's dictionary and keeps only complete, informative entries. */
export function parseDictionaryEntries(
  data: unknown,
  options: Pick<DictionaryRequestOptions, 'targetLanguages' | 'definitions'>,
  discard: (message: string) => void
): PresetWordItem[] {
  const { targetLanguages, definitions: definitionsCount } = options;
  const rawWords = isRecord(data) && Array.isArray(data.words) ? data.words : [];
  const entrySchema = WordDefinitionPresetBodySchema.element;

  const result: PresetWordItem[] = [];
  for (const rawEntry of rawWords) {
    const parsed = entrySchema.safeParse(rawEntry);
    if (!parsed.success) {
      discard(`Discarding malformed dictionary entry ${JSON.stringify(rawEntry)}: ${parsed.error.issues[0]?.message}`);
      continue;
    }

    const word = parsed.data.word.toLowerCase();
    const definitions: PresetDefItem[] = [];
    for (const def of parsed.data.definitions) {
      const text = typeof def === 'string' ? def : def.text;
      const translations = typeof def === 'string' ? {} : (def.translations ?? {});
      if (!isInformativeDefinition(text)) {
        discard(`Discarding uninformative definition "${text}" for "${word}".`);
        continue;
      }
      const missing = targetLanguages.filter((lang) => !translations[lang]?.trim());
      if (missing.length > 0) {
        discard(`Discarding definition "${text}" for "${word}": no translation to ${missing.join(', ')}.`);
        continue;
      }
      definitions.push({
        text,
        translations: Object.fromEntries(targetLanguages.map((lang) => [lang, translations[lang].trim()])),
      });
    }

    if (definitions.length === 0) {
      discard(`No usable definitions for "${word}". Discarding.`);
      continue;
    }
    const counted = applyDefinitionsCount(definitions, definitionsCount);
    result.push({ word, definitions: counted });
  }

  return result;
}

/** Fills in translations that definitions are missing, one Translator call per target language. */
export async function translateMissingDefinitions(options: {
  items: PresetWordItem[];
  language: LanguageCode;
  targetLanguages: LanguageCode[];
  translator: TranslatorService;
  log: (message: string) => void;
}): Promise<void> {
  const { items, language, targetLanguages, translator, log } = options;

  for (const targetLang of targetLanguages) {
    const missingList = Array.from(
      new Set(
        items.flatMap((item) =>
          item.definitions.filter((d) => d.text && !d.translations[targetLang]).map((d) => d.text)
        )
      )
    );
    if (missingList.length === 0) continue;

    log(`[${language} -> ${targetLang}] Translating ${missingList.length} definition(s)...`);
    const translations = await fetchTranslationsFromTranslator({
      texts: missingList,
      sourceLanguage: language,
      targetLanguage: targetLang,
      translator,
    });

    const transMap = new Map<string, string>();
    missingList.forEach((text, i) => {
      transMap.set(text, translations[i]);
    });

    for (const item of items) {
      for (const def of item.definitions) {
        const translated = transMap.get(def.text);
        if (!def.translations[targetLang] && translated) {
          def.translations[targetLang] = translated;
        }
      }
    }
  }
}

export function resolveTargetTranslationLanguages(
  language: LanguageCode,
  translationLanguages: string[] | undefined
): LanguageCode[] {
  const rawTargetLanguages =
    translationLanguages && translationLanguages.length > 0
      ? translationLanguages
          .map((l) => l.trim().toLowerCase())
          .filter((l): l is LanguageCode => l.length > 0 && l !== language && (SUPPORTED_LANGUAGES as readonly string[]).includes(l))
      : (SUPPORTED_LANGUAGES as readonly LanguageCode[]).filter((l) => l !== language);
  return Array.from(new Set(rawTargetLanguages));
}

export interface LoadedExistingPreset {
  preset: Preset;
  existingWords: Set<string>;
  existingBodyList: PresetWordItem[];
}

export async function loadExistingPresetForUpdate(
  presetId: number,
  language: LanguageCode,
  log: (message: string) => void
): Promise<LoadedExistingPreset> {
  const existingPreset = await prisma.preset.findUnique({
    where: { id: presetId },
  });

  if (!existingPreset) {
    throw new Error(`Preset with ID ${presetId} not found.`);
  }

  if (existingPreset.forLanguage.toLowerCase() !== language) {
    throw new Error(
      `Preset #${presetId} has language "${existingPreset.forLanguage}", which does not match requested language "${language}".`
    );
  }

  const existingWords = new Set<string>();
  const existingBodyList: PresetWordItem[] = [];

  if (Array.isArray(existingPreset.body)) {
    for (const rawItem of existingPreset.body) {
      const item = rawItem;
      if (isRecord(item) && typeof item.word === 'string') {
        const w = item.word.trim().toLowerCase();
        const defs: PresetDefItem[] = [];
        if (Array.isArray(item.definitions)) {
          for (const d of item.definitions) {
            if (typeof d === 'string') {
              const text = d.trim();
              if (text) defs.push({ text, translations: {} });
            } else if (isRecord(d) && typeof d.text === 'string') {
              const text = d.text.trim();
              const translations: Record<string, string> = {};
              if (isRecord(d.translations)) {
                for (const [k, v] of Object.entries(d.translations)) {
                  if (typeof v === 'string') translations[k] = v;
                }
              } else if (typeof d.translation === 'string' && d.translation.trim()) {
                const fallbackLang = language === 'ru' ? 'en' : 'ru';
                translations[fallbackLang] = d.translation.trim();
              }
              if (text) defs.push({ text, translations });
            }
          }
        }
        existingWords.add(w);
        existingBodyList.push({ word: item.word.trim(), definitions: defs });
      }
    }
  }
  log(
    `Loaded existing preset #${presetId} with ${existingWords.size} word(s); they are excluded from the LLM requests.`
  );

  return { preset: existingPreset, existingWords, existingBodyList };
}

/**
 * The run collected no words. Saving would leave an empty preset in the catalog (shown to
 * learners as a set with nothing to learn), so the run fails instead.
 */
export class EmptyPresetError extends Error {
  constructor(language: LanguageCode, presetId: number | undefined) {
    super(
      presetId
        ? `No new words were collected for preset #${presetId} ("${language}"); the preset was left unchanged.`
        : `No words were collected for a "${language}" preset; nothing was saved. Check the LLM, definer and level filter output above.`
    );
    this.name = 'EmptyPresetError';
  }
}

export async function finalizePreset(options: {
  language: LanguageCode;
  presetId: number | undefined;
  existingBodyList: PresetWordItem[];
  collectedItems: PresetWordItem[];
  targetLanguages: LanguageCode[];
  translator: TranslatorService;
  levels: Array<string | undefined>;
  theme: string | undefined;
  title: string | undefined;
  description: string | undefined;
  log: (message: string) => void;
}): Promise<PresetDto> {
  const {
    language,
    presetId,
    existingBodyList,
    collectedItems,
    targetLanguages,
    translator,
    levels,
    theme,
    title: customTitle,
    description: customDescription,
    log,
  } = options;

  if (collectedItems.length === 0) {
    throw new EmptyPresetError(language, presetId);
  }

  if (presetId) {
    log(`Updating preset #${presetId}...`);

    const mergedBody: PresetWordItem[] = [...existingBodyList, ...collectedItems];

    await translateMissingDefinitions({
      items: mergedBody,
      language,
      targetLanguages,
      translator,
      log,
    });

    const updated = await prisma.preset.update({
      where: { id: presetId },
      data: {
        body: mergedBody as unknown as Prisma.InputJsonValue,
      },
    });

    await invalidatePresetsCache();

    log(`Preset #${presetId} successfully updated with ${mergedBody.length} total words.`);
    return formatPreset(updated);
  }

  log(`Creating new preset for language "${language}"...`);

  const newBody: PresetWordItem[] = [...collectedItems];

  if (targetLanguages.length > 0) {
    log(`\nTranslating missing definitions from "${language}" to: [${targetLanguages.join(', ')}]...`);
  }
  await translateMissingDefinitions({
    items: newBody,
    language,
    targetLanguages,
    translator,
    log,
  });

  const validLevels = levels.filter((level): level is string => Boolean(level));
  const themePart = theme ? ` - ${theme}` : '';
  const levelPart = validLevels.length > 0 ? ` (${validLevels.join(', ')})` : '';
  const defaultTitle = `Preset ${language.toUpperCase()}${themePart}${levelPart} - ${newBody.length} words`.trim();
  const title = customTitle?.trim() || defaultTitle;
  const defaultDesc = theme ? `Theme: ${theme}` : null;
  const description = customDescription?.trim() || defaultDesc;

  const created = await prisma.preset.create({
    data: {
      title,
      description,
      forLanguage: language,
      type: 'word-definition',
      body: newBody as unknown as Prisma.InputJsonValue,
    },
  });

  await invalidatePresetsCache();

  log(`Preset #${created.id} ("${created.title}") successfully created with ${newBody.length} words.`);
  return formatPreset(created);
}

export async function generatePreset(options: GeneratePresetOptions): Promise<PresetDto> {
  const log = options.onProgress || (() => {});
  const language = options.language;
  const theme = options.theme?.trim();
  const singleRequest = options.singleRequest === true;
  const batch = options.batch === true;
  if (batch && !singleRequest) {
    throw new Error('Batch mode works only with single-request generation (--single-request).');
  }
  // Batch jobs are already half price; Flex applies to synchronous requests only
  const flex = options.flex === true && !batch;
  const services = resolvePresetServices(options.services, flex);
  const definitionsCount = options.definitions;
  const maxDefinitions = definitionsCount?.max;

  if (singleRequest && maxDefinitions === undefined) {
    // The size of every request is planned from words × definitions × languages
    throw new Error(
      'Single-request mode needs an upper bound on definitions per word to size its requests: set --definitions-count or --definitions-max-count.'
    );
  }

  const wordsCount = options.wordsCount && options.wordsCount > 0 ? options.wordsCount : 100;
  const levels = options.levels && options.levels.length > 0 ? options.levels.map((l) => l.trim().toUpperCase()) : [undefined];

  log(
    `Starting preset generation for language: "${language}", wordsCount: ${wordsCount}, levels: ${
      levels.filter(Boolean).join(', ') || 'none'
    }${theme ? `, theme: "${theme}"` : ''}, mode: ${singleRequest ? 'single request' : 'pipeline'}`
  );
  for (const line of describePresetServices(services, singleRequest, batch)) {
    log(`  ${line}`);
  }
  for (const warning of flexWarnings(services, singleRequest, flex)) {
    log(`WARNING: ${warning}`);
  }
  const definitionsText = describeDefinitionsCount(definitionsCount);
  if (definitionsText) {
    log(`  definitions per word: ${definitionsText}`);
  }

  // Determine target translation languages
  const targetLanguages = resolveTargetTranslationLanguages(language, options.translationLanguages);

  let requestPlan: DictionaryRequestPlan | undefined;
  if (singleRequest && maxDefinitions !== undefined) {
    requestPlan = planDictionaryRequests({
      maxDefinitions,
      translationLanguagesCount: targetLanguages.length,
      outputTokenLimit: await fetchModelOutputTokenLimit(services.dictionary),
      llm: services.dictionary,
    });
    const requestsPerLevel = Math.ceil(wordsCount / requestPlan.wordsPerRequest);
    log(
      `  request size: ~${requestPlan.tokensPerWord} output tokens per word, model output limit ${requestPlan.outputTokenLimit} → ` +
        `up to ${requestPlan.wordsPerRequest} word(s) per request, at least ${requestsPerLevel} request(s) per level` +
        (batch ? ' (sent as batch jobs)' : '')
    );
    if (requestsPerLevel > 1 && !batch) {
      throw new Error(
        `${wordsCount} words × ${maxDefinitions} definition(s) × ${targetLanguages.length} translation language(s) need ~${
          requestPlan.tokensPerWord * wordsCount
        } output tokens, more than one response of ${formatLlmSpec(services.dictionary)} can hold safely ` +
          `(${requestPlan.wordsPerRequest} word(s) per request). Run with --batch to send ${requestsPerLevel} requests as one batch job, ` +
          'or ask for fewer words, definitions or translation languages.'
      );
    }
  }

  // If presetId is specified, verify it exists and load existing words & definitions
  let existingWords = new Set<string>(); // lowercase words already in the preset being updated
  let existingBodyList: PresetWordItem[] = [];

  if (options.presetId) {
    const loaded = await loadExistingPresetForUpdate(options.presetId, language, log);
    existingWords = loaded.existingWords;
    existingBodyList = loaded.existingBodyList;
  }

  // Global map of words collected during this entire run: word -> definitions
  const runCollectedWords = new Map<string, PresetDefItem[]>();
  const globalExcludedWords = new Set<string>();

  if (options.excludedWords) {
    for (const w of options.excludedWords) {
      const normalized = w.trim().toLowerCase();
      if (normalized) globalExcludedWords.add(normalized);
    }
  }

  const isExcludedByCaller = (normalizedWord: string): boolean => {
    if (!options.excludedWords) return false;
    return options.excludedWords instanceof Set
      ? options.excludedWords.has(normalizedWord)
      : options.excludedWords.includes(normalizedWord);
  };

  const presetWords = Array.from(existingWords);

  const isCandidateWord = (normalized: string, levelCollected: Map<string, PresetDefItem[]>): boolean => {
    if (!normalized) return false;
    if (existingWords.has(normalized)) return false;
    if (globalExcludedWords.has(normalized)) return false;
    if (levelCollected.has(normalized)) return false;
    if (runCollectedWords.has(normalized)) return false;
    return true;
  };

  for (const level of levels) {
    const levelLabel = level ? `Level ${level}` : 'General';
    log(`\n--- Collecting ${wordsCount} words for ${levelLabel}${theme ? ` (Theme: ${theme})` : ''} ---`);

    const levelCollectedWords = new Map<string, PresetDefItem[]>();
    let emptyBatchCount = 0;

    while (levelCollectedWords.size < wordsCount) {
      const needed = wordsCount - levelCollectedWords.size;
      let candidates: PresetWordItem[];

      if (requestPlan && batch) {
        const plan = requestPlan;
        const sizes = Array.from({ length: Math.ceil(needed / plan.wordsPerRequest) }, (_, i) =>
          Math.min(plan.wordsPerRequest, needed - i * plan.wordsPerRequest)
        );
        log(
          `[${levelLabel}] Requesting ${needed} word(s) in a batch of ${sizes.length} request(s) (collected so far: ${levelCollectedWords.size}/${wordsCount})...`
        );
        const requestOptions = sizes.map((count) => ({
          language,
          level,
          theme,
          count,
          excludedWords: Array.from(globalExcludedWords),
          presetWords,
          targetLanguages,
          definitions: definitionsCount,
        }));
        const results = await runLlmBatch(services.dictionary, requestOptions.map(buildDictionaryRequest), (msg) =>
          log(`[${levelLabel}] ${msg}`)
        );
        const entries: PresetWordItem[] = [];
        results.forEach((result, i) => {
          if ('error' in result) {
            log(`[${levelLabel}] Batch request ${i + 1}/${results.length} failed: ${result.error}`);
            return;
          }
          entries.push(...parseDictionaryEntries(result.data, requestOptions[i], (msg) => log(`[${levelLabel}] ${msg}`)));
        });
        candidates = entries.filter((entry) => isCandidateWord(entry.word, levelCollectedWords));
        for (const entry of entries) {
          globalExcludedWords.add(entry.word);
        }
      } else if (requestPlan) {
        const requestCount = Math.min(needed, requestPlan.wordsPerRequest);
        log(
          `[${levelLabel}] Requesting dictionary of ${requestCount} word(s) with definitions and translations in one LLM request (collected so far: ${levelCollectedWords.size}/${wordsCount})...`
        );
        const entries = await fetchDictionaryFromLLM({
          language,
          level,
          theme,
          count: requestCount,
          excludedWords: Array.from(globalExcludedWords),
          presetWords,
          targetLanguages,
          definitions: definitionsCount,
          llm: services.dictionary,
          onDiscard: (msg) => log(`[${levelLabel}] ${msg}`),
        });
        candidates = entries.filter((entry) => isCandidateWord(entry.word, levelCollectedWords));
        for (const entry of entries) {
          globalExcludedWords.add(entry.word);
        }
      } else {
        const batchCount = Math.min(Math.max(needed, 5), 50);
        log(`[${levelLabel}] Requesting batch of ${batchCount} words from LLM (collected so far: ${levelCollectedWords.size}/${wordsCount})...`);

        const wordsFromLlm = await fetchWordsFromLLM({
          language,
          level,
          theme,
          count: batchCount,
          excludedWords: Array.from(globalExcludedWords),
          presetWords,
          llm: services.words,
        });

        const newWords = wordsFromLlm.filter((w) => isCandidateWord(w.trim().toLowerCase(), levelCollectedWords));
        for (const word of wordsFromLlm) {
          globalExcludedWords.add(word);
        }

        candidates = await defineAndFilterWords({
          words: newWords,
          language,
          level,
          levelLabel,
          services,
          definitions: definitionsCount,
          log,
        });
      }

      if (candidates.length === 0) {
        emptyBatchCount++;
        if (emptyBatchCount >= 5) {
          log(`[${levelLabel}] Warning: LLM returned no new words after 5 attempts. Stopping collection for this level.`);
          break;
        }
        continue;
      }
      emptyBatchCount = 0;

      for (const { word, definitions } of candidates) {
        const normalizedWord = word.trim().toLowerCase();

        if (existingWords.has(normalizedWord)) {
          log(`[${levelLabel}] Word "${word}" is already in preset #${options.presetId}. Discarding.`);
          continue;
        }
        if (isExcludedByCaller(normalizedWord)) {
          log(`[${levelLabel}] Word "${word}" is in excluded words list. Discarding.`);
          continue;
        }
        if (runCollectedWords.has(normalizedWord) || levelCollectedWords.has(normalizedWord)) {
          log(`[${levelLabel}] Word "${word}" already collected. Discarding.`);
          continue;
        }

        log(`[${levelLabel}] Word "${word}" accepted with ${definitions.length} definition(s).`);
        levelCollectedWords.set(normalizedWord, definitions);

        log(`[${levelLabel}] Progress: ${levelCollectedWords.size}/${wordsCount} words collected.`);

        if (levelCollectedWords.size >= wordsCount) {
          break;
        }
      }
    }

    // Merge level words into runCollectedWords
    for (const [word, defs] of levelCollectedWords.entries()) {
      const existing = runCollectedWords.get(word);
      if (existing) {
        const existingSet = new Set(existing.map((d) => d.text.toLowerCase()));
        for (const d of defs) {
          if (!existingSet.has(d.text.toLowerCase())) {
            existing.push(d);
            existingSet.add(d.text.toLowerCase());
          }
        }
      } else {
        runCollectedWords.set(word, [...defs]);
      }
    }
  }

  log(`\nCollection completed. Total unique words collected in this run: ${runCollectedWords.size}.`);

  const collectedItems: PresetWordItem[] = Array.from(runCollectedWords.entries()).map(([word, definitions]) => ({
    word,
    definitions,
  }));

  return finalizePreset({
    language,
    presetId: options.presetId,
    existingBodyList,
    collectedItems,
    targetLanguages,
    translator: services.translator,
    levels,
    theme,
    title: options.title,
    description: options.description,
    log,
  });
}

/** Pipeline mode: dictionary definitions from the Definer, then filtered and masked by the LLM. */
async function defineAndFilterWords(options: {
  words: string[];
  language: LanguageCode;
  level: string | undefined;
  levelLabel: string;
  services: PresetGenerationServices;
  definitions: DefinitionsCount | undefined;
  log: (message: string) => void;
}): Promise<PresetWordItem[]> {
  const { words, language, level, levelLabel, services, definitions, log } = options;
  if (words.length === 0) return [];

  log(`[${levelLabel}] Fetching definitions for ${words.length} candidate word(s)...`);
  const rawDefinitionsBatch = await fetchDefinitionsBatchFromDefiner(words, language, services.definer);

  const candidateBatch: WordDefinitionsItem[] = [];
  words.forEach((word, idx) => {
    const rawDefinitions = rawDefinitionsBatch[idx];
    if (!rawDefinitions || rawDefinitions.length === 0) {
      log(`[${levelLabel}] No definitions found for "${word}". Discarding.`);
      return;
    }
    candidateBatch.push({ word, definitions: rawDefinitions });
  });

  if (candidateBatch.length === 0) return [];

  log(
    `[${levelLabel}] Batch filtering definitions for ${candidateBatch.length} word(s) strictly for level ${
      level ?? 'general'
    } and masking target words...`
  );
  const batchResults = await filterDefinitionsBatchWithLLM({
    language,
    level,
    items: candidateBatch,
    definitions,
    llm: services.filter,
  });

  const result: PresetWordItem[] = [];
  for (const { word, filteredDefinitions } of batchResults) {
    if (filteredDefinitions.length === 0) {
      log(`[${levelLabel}] No definitions remaining after filtering for "${word}". Discarding.`);
      continue;
    }
    const counted = applyDefinitionsCount(filteredDefinitions, definitions);
    result.push({ word, definitions: counted.map((text) => ({ text, translations: {} })) });
  }
  return result;
}
