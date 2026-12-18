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

type Schema = Record<string, unknown>;

function isRecord(value: unknown): value is Schema {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function propertiesOf(schema: unknown): Schema {
  return isRecord(schema) && isRecord(schema.properties) ? schema.properties : {};
}

function itemsOf(schema: unknown): unknown {
  return isRecord(schema) ? schema.items : undefined;
}

/** Property names of an object schema, sorted, joined: a fingerprint of its shape. */
function shapeOf(schema: unknown): string {
  return Object.keys(propertiesOf(schema)).sort().join(',');
}

/** A minimal value that matches a strict schema, for schemas the mock has no special answer for. */
function valueFromSchema(schema: unknown): unknown {
  if (!isRecord(schema)) return null;
  if (Array.isArray(schema.anyOf)) return valueFromSchema(schema.anyOf[0]);
  if (Array.isArray(schema.enum)) return schema.enum[0];
  switch (schema.type) {
    case 'object':
      return Object.fromEntries(Object.entries(propertiesOf(schema)).map(([key, prop]) => [key, valueFromSchema(prop)]));
    case 'array':
      return [valueFromSchema(schema.items)];
    case 'string':
      return 'mock';
    case 'number':
    case 'integer':
      return 1;
    case 'boolean':
      return true;
    default:
      return null;
  }
}

function maskWord(text: string, word: string): string {
  if (!word) return text;
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.replace(new RegExp(`(?<=^|[^\\p{L}\\p{N}_])${escaped}(?=$|[^\\p{L}\\p{N}_])`, 'gui'), '***');
}

/** The JSON value that follows `marker` in the prompt. */
function jsonAfter(prompt: string, marker: RegExp): unknown {
  const match = prompt.match(marker);
  if (!match) throw new Error(`Mock LLM: the prompt has no ${marker} block`);
  return JSON.parse(match[1]);
}

/** Single-request dictionary: words with masked definitions and their translations. */
function mockDictionary(schema: unknown, prompt: string, batchExcluded: Set<string> | undefined): unknown {
  const definitionsSchema = propertiesOf(itemsOf(propertiesOf(schema).words)).definitions;
  const translationsSchema = propertiesOf(itemsOf(definitionsSchema)).translations;
  const languages = Object.keys(propertiesOf(translationsSchema));
  const maxItems = isRecord(definitionsSchema) && typeof definitionsSchema.maxItems === 'number' ? definitionsSchema.maxItems : 2;
  // minItems is asked for in the prompt only: "between 2 and 3 definition(s)", "exactly 2", "at least 2"
  const minMatch = prompt.match(/(?:between|exactly|at least)\s+(\d+)\s+(?:and\s+\d+\s+)?definition/i);
  const count = Math.min(maxItems, minMatch ? parseInt(minMatch[1], 10) : 1);

  return {
    words: selectUniqueMockWords(prompt, batchExcluded).map((word) => ({
      word,
      definitions: Array.from({ length: count }, (_, i) => ({
        text: `A clear mock explanation #${i + 1} describing *** in everyday context`,
        translations: Object.fromEntries(languages.map((lang) => [lang, `[${lang}] Mock translation #${i + 1} for ***`])),
      })),
    })),
  };
}

/** Definer draft: two senses of the word. */
function mockSenses(): unknown {
  return {
    senses: [1, 2].map((n) => ({ partOfSpeech: 'noun', meaning: `Mock sense ${n}`, example: `Mock example ${n}.` })),
  };
}

/** Definer grouping: draft senses with the same number (`A1`, `B1`, ...) are one meaning, as drafts that agree. */
function mockMeanings(prompt: string, model: string): unknown {
  const byNumber = new Map<string, string[]>();
  for (const match of prompt.matchAll(/^([A-Z])(\d+) \(/gm)) {
    const members = byNumber.get(match[2]);
    if (members) members.push(`${match[1]}${match[2]}`);
    else byNumber.set(match[2], [`${match[1]}${match[2]}`]);
  }
  return {
    meanings: [...byNumber.entries()].map(([number, members]) => ({
      members,
      partOfSpeech: 'noun',
      text: `[Mock LLM: ${model}] Definition ${number}`,
      tags: [],
      levels: ['A1'],
    })),
  };
}

/** Definer (FreeDictionary): CEFR levels and tags of the definitions listed under `Word [1] "word":`. */
function mockDefinitionLevels(prompt: string): unknown {
  const blocks = prompt.split(/^Word \[(\d+)\] "[^"]*":$/m);
  const words: Array<{ wordIndex: number; definitionsByIndex: Array<{ definitionIndex: number; tags: string[]; levels: string[] }> }> = [];
  for (let i = 1; i < blocks.length; i += 2) {
    const definitionIndexes = [...blocks[i + 1].matchAll(/^\s+(\d+)\. /gm)].map((m) => parseInt(m[1], 10));
    words.push({
      wordIndex: parseInt(blocks[i], 10),
      definitionsByIndex: definitionIndexes.map((definitionIndex) => ({ definitionIndex, tags: [], levels: ['A1'] })),
    });
  }
  return { words };
}

/** Preset filter: keeps every definition, masking the word; an all-mask definition is rewritten. */
function mockFilteredDefinitions(prompt: string, model: string): unknown {
  const items = jsonAfter(prompt, /evaluate the following definitions for the words:\s*(\[[\s\S]*?\])\n\nTasks:/i) as Array<{
    word: string;
    definitions: string[];
  }>;
  return {
    results: items.map(({ word, definitions }) => ({
      word,
      filteredDefinitions: definitions.map((definition) => {
        const masked = maskWord(definition, word);
        return masked.replace(/\*\*\*/g, '').trim().length > 0 ? masked : `A mock learner definition explaining *** (${model})`;
      }),
    })),
  };
}

/** Translator: the texts listed after `Texts:`, marked as translated. */
function mockTranslations(prompt: string, model: string): unknown {
  const texts = jsonAfter(prompt, /Texts:\s*\n(\[[\s\S]*\])/i) as string[];
  return { translations: texts.map((text) => `[Mock LLM: ${model}] ${text}`) };
}

/** Image keywords: English words of the definition, the target word first, one per set. */
function mockKeywordSets(prompt: string): unknown {
  const targetMatch = prompt.match(/target word "([^"]+)"/i);
  const rawTarget = targetMatch ? targetMatch[1].toLowerCase() : '';
  const target = /^[a-z0-9\s-]+$/.test(rawTarget) ? rawTarget : '';
  const definitionMatch = prompt.match(/definition:\s*\n"([^"]+)"/i);
  const definition = definitionMatch ? definitionMatch[1] : '';
  const tokens = definition
    .replace(/[^a-zA-Z0-9\s-]/g, '')
    .split(/\s+/)
    .map((w) => w.toLowerCase())
    .filter((w) => w.length > 3)
    .slice(0, 3);
  const keywords = target ? [target, ...tokens.filter((w) => w !== target)] : tokens;
  return { keywordSets: (keywords.length > 0 ? keywords : ['image', 'card']).map((k) => [k]) };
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

  constructor(timeoutMs: number) {
    this.timeout = timeoutMs;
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
        const data = await this.generateWithExclusions({ ...request, model: entry.model, serviceTier: 'standard' }, batchExcluded);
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

  /** Answers the way the real models do: strictly in the requested schema. The task is told by the schema's shape. */
  private async generateWithExclusions(options: GenerateOptions, batchExcluded?: Set<string>): Promise<unknown> {
    if (this.timeout > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.timeout));
    }

    const { jsonSchema, prompt, model } = options;
    const words = propertiesOf(jsonSchema).words;
    switch (shapeOf(jsonSchema)) {
      case 'words': {
        const item = itemsOf(words);
        if (isRecord(item) && item.type === 'string') return { words: selectUniqueMockWords(prompt, batchExcluded) };
        switch (shapeOf(item)) {
          case 'definitions,word':
            return mockDictionary(jsonSchema, prompt, batchExcluded);
          case 'definitionsByIndex,wordIndex':
            return mockDefinitionLevels(prompt);
        }
        break;
      }
      case 'senses':
        return mockSenses();
      case 'meanings':
        return mockMeanings(prompt, model);
      case 'results':
        return mockFilteredDefinitions(prompt, model);
      case 'translations':
        return mockTranslations(prompt, model);
      case 'keywordSets':
        return mockKeywordSets(prompt);
    }
    return valueFromSchema(jsonSchema);
  }
}
