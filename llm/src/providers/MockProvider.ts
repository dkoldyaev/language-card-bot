import { env } from '../core/env';
import type {
  BatchRequestInput,
  BatchRequestResult,
  BatchStatus,
  GenerateOptions,
  ILLMProvider,
  ModelInfo,
} from '../core/ILLMProvider';

/** Same order of magnitude as real Gemini models, so size checks behave realistically in tests. */
const MOCK_OUTPUT_TOKEN_LIMIT = 65536;

interface MockBatchEntry {
  model: string;
  requests: BatchRequestInput[];
  readyAtMs: number;
  pendingChecksRemaining: number;
  resolvedResults?: BatchRequestResult[];
  failedError?: string;
}

/**
 * Emulates asynchronous provider batch jobs across HTTP create & poll requests.
 * Jobs start in `running` state and transition to `succeeded` once their polling/time threshold is met.
 */
const mockBatches = new Map<string, MockBatchEntry>();
let nextMockBatchSeq = 0;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

interface SingleRequestDictionarySchemaInfo {
  isDictionaryFormat: boolean;
  minDefinitions: number;
  maxDefinitions: number;
  targetLanguages: string[];
}

/**
 * Inspects `jsonFormat` to detect single-request preset dictionary generation:
 * `{ properties: { words: { items: { properties: { word, definitions: { items: { properties: { text, translations } } } } } } } }`
 */
function inspectDictionaryFormat(
  jsonFormat: GenerateOptions['jsonFormat'],
  prompt: string
): SingleRequestDictionarySchemaInfo {
  let parsed: unknown = jsonFormat;
  if (typeof jsonFormat === 'string') {
    try {
      parsed = JSON.parse(jsonFormat);
    } catch {
      parsed = null;
    }
  }
  if (!isRecord(parsed) || !isRecord(parsed.properties) || !isRecord(parsed.properties.words)) {
    return { isDictionaryFormat: false, minDefinitions: 1, maxDefinitions: 2, targetLanguages: [] };
  }
  const wordsSchema = parsed.properties.words;
  const wordItem = isRecord(wordsSchema.items) ? wordsSchema.items : undefined;
  const wordProps = wordItem && isRecord(wordItem.properties) ? wordItem.properties : undefined;
  const defsSchema = wordProps && isRecord(wordProps.definitions) ? wordProps.definitions : undefined;
  if (!defsSchema) {
    return { isDictionaryFormat: false, minDefinitions: 1, maxDefinitions: 2, targetLanguages: [] };
  }

  const defItem = isRecord(defsSchema.items) ? defsSchema.items : undefined;
  const defProps = defItem && isRecord(defItem.properties) ? defItem.properties : undefined;
  if (!defProps || !('text' in defProps) || !('translations' in defProps)) {
    return { isDictionaryFormat: false, minDefinitions: 1, maxDefinitions: 2, targetLanguages: [] };
  }

  let promptMin: number | undefined;
  const betweenMatch = prompt.match(/between\s+(\d+)\s+and\s+(\d+)\s+definition/i);
  const exactOrAtLeastMatch = prompt.match(/(?:exactly|at least)\s+(\d+)\s+definition/i);
  if (betweenMatch) {
    promptMin = parseInt(betweenMatch[1], 10);
  } else if (exactOrAtLeastMatch) {
    promptMin = parseInt(exactOrAtLeastMatch[1], 10);
  }

  const rawMin = typeof defsSchema.minItems === 'number' && defsSchema.minItems >= 1 ? defsSchema.minItems : promptMin;
  const rawMax = typeof defsSchema.maxItems === 'number' && defsSchema.maxItems >= 1 ? defsSchema.maxItems : undefined;
  const minDefinitions = rawMin ?? 1;
  const maxDefinitions = rawMax ?? Math.max(minDefinitions, 2);

  const translationsSchema = isRecord(defProps.translations) ? defProps.translations : undefined;
  let targetLanguages: string[] = [];
  if (translationsSchema && Array.isArray(translationsSchema.required)) {
    targetLanguages = translationsSchema.required.filter((l): l is string => typeof l === 'string');
  } else if (translationsSchema && isRecord(translationsSchema.properties)) {
    targetLanguages = Object.keys(translationsSchema.properties);
  }

  return {
    isDictionaryFormat: true,
    minDefinitions,
    maxDefinitions,
    targetLanguages,
  };
}

function selectUniqueMockWords(prompt: string, batchExcluded?: Set<string>): string[] {
  const countMatch = prompt.match(/(\d+)\s+(?:common\s+)?(?:unique\s+)?words/i);
  const count = countMatch ? Math.min(parseInt(countMatch[1], 10), 200) : 5;

  const excludedMatch =
    prompt.match(/exclude:[^.\n]+/i) || prompt.match(/not include any of the following words:\s*([^.\n]+)/i);
  const excluded = new Set<string>(batchExcluded);
  if (excludedMatch) {
    excludedMatch[1]
      .split(',')
      .map((w) => w.trim().toLowerCase())
      .forEach((w) => {
        if (w) excluded.add(w);
      });
  }

  const defaultWords = [
    'apple', 'banana', 'orange', 'water', 'bread', 'house', 'tree', 'cat', 'dog', 'sun',
    'book', 'car', 'city', 'friend', 'school', 'table', 'chair', 'time', 'door', 'road',
    'light', 'music', 'family', 'child', 'hand', 'eye', 'world', 'room', 'mother', 'father',
  ];

  const words: string[] = [];
  let idx = 0;
  while (words.length < count && idx < 5000) {
    const candidate = idx < defaultWords.length ? defaultWords[idx] : `word${idx + 1}`;
    if (!excluded.has(candidate)) {
      words.push(candidate);
      if (batchExcluded) batchExcluded.add(candidate);
    }
    idx++;
  }
  return words;
}

export function resetMockBatches(): void {
  mockBatches.clear();
  nextMockBatchSeq = 0;
}

export class MockProvider implements ILLMProvider {
  private timeout: number;

  constructor() {
    this.timeout = env.MOCK_TIMEOUT ? parseInt(env.MOCK_TIMEOUT, 10) : 0;
  }

  async getModelInfo(_model: string): Promise<ModelInfo> {
    return { outputTokenLimit: MOCK_OUTPUT_TOKEN_LIMIT };
  }

  async createBatch(model: string, requests: BatchRequestInput[]): Promise<string> {
    nextMockBatchSeq++;
    const id = `mock-batch-${nextMockBatchSeq}`;
    // Emulate real async provider Batch API behavior:
    // - Always returns `running` on the first status poll so the delayed poll chain is exercised end-to-end.
    // - Also respects MOCK_TIMEOUT if a longer processing delay is configured.
    mockBatches.set(id, {
      model,
      requests,
      readyAtMs: Date.now() + this.timeout,
      pendingChecksRemaining: 1,
    });
    return id;
  }

  async getBatch(id: string): Promise<BatchStatus> {
    const entry = mockBatches.get(id);
    if (!entry) {
      return { state: 'failed', error: `Unknown mock batch ${id}` };
    }
    if (entry.failedError) {
      return { state: 'failed', error: entry.failedError };
    }
    if (entry.resolvedResults) {
      return { state: 'succeeded', results: entry.resolvedResults };
    }

    if (entry.pendingChecksRemaining > 0) {
      entry.pendingChecksRemaining--;
      return { state: 'running' };
    }
    if (Date.now() < entry.readyAtMs) {
      return { state: 'running' };
    }

    const batchExcluded = new Set<string>();
    const results: BatchRequestResult[] = [];
    for (const request of entry.requests) {
      try {
        const data = await this.generateWithExclusions({ ...request, model: entry.model }, batchExcluded);
        results.push({ data });
      } catch (err: unknown) {
        results.push({ error: err instanceof Error ? err.message : String(err) });
      }
    }
    entry.resolvedResults = results;
    return { state: 'succeeded', results };
  }

  async generate(options: GenerateOptions): Promise<unknown> {
    return this.generateWithExclusions(options);
  }

  private async generateWithExclusions(options: GenerateOptions, batchExcluded?: Set<string>): Promise<unknown> {
    if (this.timeout > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.timeout));
    }

    // Single-request / Batch API dictionary schema (words with masked definitions and translations map)
    const dictInfo = inspectDictionaryFormat(options.jsonFormat, options.prompt);
    if (dictInfo.isDictionaryFormat) {
      const words = selectUniqueMockWords(options.prompt, batchExcluded);
      const definitionsPerWord = Math.min(dictInfo.maxDefinitions, Math.max(dictInfo.minDefinitions, 1));
      let langs = dictInfo.targetLanguages;
      if (langs.length === 0) {
        const promptLangMatch = options.prompt.match(/each of these languages:\s*([^.\n]+)/i);
        if (promptLangMatch) {
          langs = promptLangMatch[1]
            .split(',')
            .map((l) => l.trim().toLowerCase())
            .filter((l) => l.length > 0);
        }
      }

      return {
        words: words.map((word) => ({
          word,
          definitions: Array.from({ length: definitionsPerWord }, (_, defIdx) => {
            const text = `A clear mock explanation #${defIdx + 1} describing *** in everyday context`;
            const translations = Object.fromEntries(
              langs.map((lang) => [lang, `[${lang}] Mock translation #${defIdx + 1} for ***`])
            );
            return { text, translations };
          }),
        })),
      };
    }

    const formatStr = typeof options.jsonFormat === 'string'
      ? options.jsonFormat
      : JSON.stringify(options.jsonFormat);

    // If schema specifies keywords, return extracted keywords (MUST be English, target word first)
    if (formatStr.includes('keywords')) {
      const wordMatch = options.prompt.match(/target word[:\s]+"([^"]+)"/i);
      const rawTargetWord = wordMatch ? wordMatch[1].trim().toLowerCase() : '';
      const targetWord = /^[a-zA-Z0-9\s-]+$/.test(rawTargetWord) ? rawTargetWord : '';

      const match = options.prompt.match(/definition[:\s]*\n?"([^"]+)"/i) || options.prompt.match(/"([^"]+)"/);
      const text = match ? match[1] : options.prompt;
      // Filter strictly English ASCII words
      let englishTokens = text
        .replace(/[^a-zA-Z0-9\s-]/g, '')
        .split(/\s+/)
        .map((w) => w.trim().toLowerCase())
        .filter((w) => w.length > 3 && /^[a-zA-Z0-9\s-]+$/.test(w))
        .slice(0, 3);

      if (targetWord) {
        englishTokens = [targetWord, ...englishTokens.filter((w) => w !== targetWord)];
      }

      return {
        keywords: englishTokens.length > 0 ? englishTokens : ['image', 'card'],
      };
    }

    // If schema specifies filteredDefinitions (batch or single), return filtered definitions
    if (formatStr.includes('filteredDefinitions')) {
      // Batch filter format: { properties: { results: { items: { properties: { word, filteredDefinitions } } } } }
      if (formatStr.includes('"results"')) {
        const arrayMatch = options.prompt.match(/evaluate the following definitions for the words:\s*(\[[\s\S]*?\])\n\nTasks:/i);
        if (arrayMatch) {
          try {
            const parsedItems = JSON.parse(arrayMatch[1]) as Array<{ word?: string; definitions?: string[] }>;
            if (Array.isArray(parsedItems)) {
              return {
                results: parsedItems.map((item) => {
                  const w = String(item.word ?? '').trim();
                  const escaped = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                  const regex = escaped
                    ? new RegExp(`(?<=^|[^\\p{L}\\p{N}_])${escaped}(?=$|[^\\p{L}\\p{N}_])`, 'gui')
                    : null;
                  const rawDefs = Array.isArray(item.definitions) && item.definitions.length > 0
                    ? item.definitions
                    : [`[Mock LLM: ${options.model}] Definition for ${w}`];
                  return {
                    word: w,
                    filteredDefinitions: rawDefs.map((d) => {
                      const masked = regex ? String(d).replace(regex, '***') : String(d);
                      return masked.replace(/\*\*\*/g, '').trim().length > 0
                        ? masked
                        : `A mock learner definition explaining *** (${options.model})`;
                    }),
                  };
                }),
              };
            }
          } catch {
            // fall through to single-word handling
          }
        }
      }

      const wordMatch = options.prompt.match(/Target word:\s*"([^"]+)"/i) || options.prompt.match(/word\s+"([^"]+)"/i);
      const targetWord = wordMatch ? wordMatch[1].trim() : '';

      const maskFn = (str: string) => {
        if (!targetWord) return str;
        const escaped = targetWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const regex = new RegExp(`(?<=^|[^\\p{L}\\p{N}_])${escaped}(?=$|[^\\p{L}\\p{N}_])`, 'gui');
        return str.replace(regex, '***');
      };

      const match = options.prompt.match(/\[[\s\S]*?\]/);
      if (match) {
        try {
          const parsed = JSON.parse(match[0]);
          if (Array.isArray(parsed) && parsed.length > 0) {
            return {
              filteredDefinitions: parsed.map((d: unknown) => maskFn(String(d))),
            };
          }
        } catch {
          // fallback
        }
      }
      return {
        filteredDefinitions: [
          maskFn(`[Mock LLM: ${options.model}] Definition 1`),
        ],
      };
    }

    // If schema specifies words, return words array
    if (formatStr.includes('words')) {
      return { words: selectUniqueMockWords(options.prompt, batchExcluded) };
    }

    // If schema specifies definitions, return definitions
    if (formatStr.includes('definitions')) {
      return {
        definitions: [
          `[Mock LLM: ${options.model}] Definition 1 for prompt`,
          `[Mock LLM: ${options.model}] Definition 2 for prompt`,
        ],
      };
    }

    // If schema specifies translations array, return translations array
    if (formatStr.includes('translations')) {
      const match = options.prompt.match(/Texts:\s*\n(\[[\s\S]*?\])/i) || options.prompt.match(/(\[[\s\S]*?\])/);
      if (match) {
        try {
          const parsed = JSON.parse(match[1]);
          if (Array.isArray(parsed)) {
            return {
              translations: parsed.map((t: unknown) => `[Mock LLM: ${options.model}] ${String(t)}`),
            };
          }
        } catch {
          // fallback
        }
      }
      return {
        translations: [`[Mock LLM: ${options.model}] Translation`],
      };
    }

    // If schema specifies translatedText or translation, return translated text
    if (formatStr.includes('translatedText') || formatStr.includes('translation')) {
      const match = options.prompt.match(/Text:\s*\n"([^"]+)"/) || options.prompt.match(/"([^"]+)"/);
      const text = match ? match[1] : 'text';
      return {
        translatedText: `[Mock LLM: ${options.model}] ${text}`,
      };
    }

    // Generic mock response
    return {
      mock: true,
      model: options.model,
      prompt: options.prompt,
      message: 'Mock response matching format',
    };
  }
}
