export type LLMProviderType = 'mistral' | 'gemini' | 'mock';

/** "flex": Gemini Flex inference (half price, minutes of latency, may be shed under load). */
export type ServiceTier = 'standard' | 'flex';

export interface GenerateOptions {
  prompt: string;
  model: string;
  jsonFormat: string | Record<string, unknown>;
  serviceTier?: ServiceTier;
}

export interface ModelInfo {
  /** Most tokens the model may produce in one response. */
  outputTokenLimit: number;
}

/** One request of a batch job: the same prompt and format a generate call takes. */
export interface BatchRequestInput {
  prompt: string;
  jsonFormat: string | Record<string, unknown>;
}

/** Outcome of one batch request, in the order the requests were given. */
export type BatchRequestResult = { data: unknown } | { error: string };

export type BatchStatus =
  | { state: 'running' }
  | { state: 'succeeded'; results: BatchRequestResult[] }
  | { state: 'failed'; error: string };

export interface ILLMProvider {
  generate(options: GenerateOptions): Promise<unknown>;
  getModelInfo(model: string): Promise<ModelInfo>;
  /** Submits the requests as one batch job (half price, up to ~24 h); returns the job id. */
  createBatch(model: string, requests: BatchRequestInput[]): Promise<string>;
  getBatch(id: string): Promise<BatchStatus>;
}

export function formatToString(jsonFormat: string | Record<string, unknown>): string {
  return typeof jsonFormat === 'string' ? jsonFormat : JSON.stringify(jsonFormat, null, 2);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Parses `jsonFormat` into a strict JSON Schema object when a JSON Schema (`type` + `properties` / `items`) is given.
 * Recursively sets `additionalProperties: false` and ensures every property of an object is listed in `required`
 * (making previously optional properties nullable) so strict structured output decoding works across Gemini and Mistral.
 * Returns `undefined` when `jsonFormat` is a free-text format description rather than a JSON Schema.
 */
export function toStrictJsonSchema(jsonFormat: string | Record<string, unknown>): Record<string, unknown> | undefined {
  let candidate: unknown = jsonFormat;
  if (typeof jsonFormat === 'string') {
    const trimmed = jsonFormat.trim();
    if (!trimmed.startsWith('{')) return undefined;
    try {
      candidate = JSON.parse(trimmed);
    } catch {
      return undefined;
    }
  }
  if (!isPlainRecord(candidate)) return undefined;
  const rootType = candidate.type;
  const looksLikeJsonSchema =
    (rootType === 'object' && isPlainRecord(candidate.properties)) ||
    (rootType === 'array' && isPlainRecord(candidate.items)) ||
    (rootType === 'object' && Object.keys(candidate).length === 1);
  if (!looksLikeJsonSchema) return undefined;

  return normalizeSchemaNode(candidate);
}

function makeNullableNode(node: Record<string, unknown>): Record<string, unknown> {
  const t = node.type;
  if (typeof t === 'string' && t !== 'null') {
    return { ...node, type: [t, 'null'] };
  }
  if (Array.isArray(t) && !t.includes('null')) {
    return { ...node, type: [...t, 'null'] };
  }
  return node;
}

function normalizeSchemaNode(node: Record<string, unknown>): Record<string, unknown> {
  const clone: Record<string, unknown> = { ...node };

  if (clone.type === 'object' || isPlainRecord(clone.properties)) {
    const rawProps = isPlainRecord(clone.properties) ? clone.properties : {};
    const propKeys = Object.keys(rawProps);
    const existingRequired = new Set<string>(
      Array.isArray(clone.required) ? clone.required.filter((k): k is string => typeof k === 'string') : []
    );
    const hasExplicitPartialRequired = existingRequired.size > 0 && existingRequired.size < propKeys.length;

    const normalizedProps: Record<string, unknown> = {};
    for (const key of propKeys) {
      const propVal = rawProps[key];
      let normalizedProp = isPlainRecord(propVal) ? normalizeSchemaNode(propVal) : propVal;
      if (hasExplicitPartialRequired && !existingRequired.has(key) && isPlainRecord(normalizedProp)) {
        normalizedProp = makeNullableNode(normalizedProp);
      }
      normalizedProps[key] = normalizedProp;
    }

    clone.type = 'object';
    clone.properties = normalizedProps;
    clone.required = propKeys;
    clone.additionalProperties = false;
  }

  if (isPlainRecord(clone.items)) {
    clone.items = normalizeSchemaNode(clone.items);
  } else if (Array.isArray(clone.items)) {
    clone.items = clone.items.map((item) => (isPlainRecord(item) ? normalizeSchemaNode(item) : item));
  }

  for (const combinator of ['anyOf', 'oneOf', 'allOf'] as const) {
    if (Array.isArray(clone[combinator])) {
      clone[combinator] = (clone[combinator] as unknown[]).map((branch) =>
        isPlainRecord(branch) ? normalizeSchemaNode(branch) : branch
      );
    }
  }

  if (isPlainRecord(clone.$defs)) {
    clone.$defs = Object.fromEntries(
      Object.entries(clone.$defs).map(([k, v]) => [k, isPlainRecord(v) ? normalizeSchemaNode(v) : v])
    );
  }

  return clone;
}

/** Parses model output as JSON, tolerating a ```json fence around it. */
export function parseJsonContent(provider: LLMProviderType, raw: string): unknown {
  const cleanContent = raw.replace(/^```json\s*/i, '').replace(/\s*```$/i, '').trim();
  try {
    return JSON.parse(cleanContent);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to parse ${provider} response as JSON: ${message}. Content: ${cleanContent}`);
  }
}

/** The model stopped because it hit its output token limit: the JSON it returned is cut off. */
export class OutputTruncatedError extends Error {
  constructor(provider: LLMProviderType, model: string) {
    super(
      `${provider} model "${model}" hit its output token limit and the response was cut off. Ask for less output per request.`
    );
    this.name = 'OutputTruncatedError';
  }
}
