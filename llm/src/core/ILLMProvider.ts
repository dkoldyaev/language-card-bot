import { z } from 'zod';

export const LLM_PROVIDERS = ['mistral', 'gemini', 'mock'] as const;
export type LLMProviderType = (typeof LLM_PROVIDERS)[number];

/** "flex": Gemini Flex inference (half price, minutes of latency, may be shed under load). */
export const SERVICE_TIERS = ['standard', 'flex'] as const;
export type ServiceTier = (typeof SERVICE_TIERS)[number];

/**
 * A strict JSON Schema (see `findStrictSchemaViolations`): the shape providers decode the
 * answer into and the service checks the answer against.
 */
export type JsonSchema = Record<string, unknown>;

export interface GenerateOptions {
  prompt: string;
  model: string;
  jsonSchema: JsonSchema;
  serviceTier: ServiceTier;
}

export interface ModelInfo {
  /** Most tokens the model may produce in one response. */
  outputTokenLimit: number;
}

/** One request of a batch job: the same prompt and schema a generate call takes. */
export interface BatchRequestInput {
  prompt: string;
  jsonSchema: JsonSchema;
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

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Lists why `node` is not a strict structured-output schema. Strict means: every object lists
 * its `properties`, has `additionalProperties: false` and requires every property (an absent
 * value is modelled explicitly, never as an optional key); every array describes its `items`.
 * Gemini and Mistral decode only such schemas reliably, and the answer can then be checked
 * against the very same schema.
 */
export function findStrictSchemaViolations(node: unknown, path = '$'): string[] {
  if (!isPlainRecord(node)) return [`${path}: a schema must be an object`];

  const violations: string[] = [];
  if (Array.isArray(node.anyOf)) {
    node.anyOf.forEach((branch, i) => {
      violations.push(...findStrictSchemaViolations(branch, `${path}.anyOf[${i}]`));
    });
    return violations;
  }

  switch (node.type) {
    case 'object': {
      if (!isPlainRecord(node.properties)) return [`${path}: an object must list its properties`];
      const keys = Object.keys(node.properties);
      if (node.additionalProperties !== false) violations.push(`${path}: additionalProperties must be false`);
      const required = Array.isArray(node.required) ? node.required : [];
      const missing = keys.filter((key) => !required.includes(key));
      if (missing.length > 0) violations.push(`${path}: every property must be required, not: ${missing.join(', ')}`);
      for (const key of keys) {
        violations.push(...findStrictSchemaViolations(node.properties[key], `${path}.${key}`));
      }
      return violations;
    }
    case 'array':
      return findStrictSchemaViolations(node.items, `${path}[]`);
    case 'string':
    case 'number':
    case 'integer':
    case 'boolean':
    case 'null':
      return [];
    default:
      return [`${path}: unsupported type ${JSON.stringify(node.type)}`];
  }
}

/** The model's answer is not valid JSON or does not match the requested schema. */
export class InvalidOutputError extends Error {
  constructor(provider: LLMProviderType, model: string, reason: string) {
    super(`${provider} model "${model}" returned an answer that does not match the requested schema: ${reason}`);
    this.name = 'InvalidOutputError';
  }
}

/** Parses the model's answer as JSON. Strict structured output never wraps it in anything. */
export function parseJsonContent(provider: LLMProviderType, model: string, raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    throw new InvalidOutputError(provider, model, `not JSON (${message}). Content: ${raw}`);
  }
}

/** Throws InvalidOutputError unless `data` matches `jsonSchema`. */
export function assertMatchesSchema(provider: LLMProviderType, model: string, jsonSchema: JsonSchema, data: unknown): void {
  const result = z.fromJSONSchema(jsonSchema).safeParse(data);
  if (!result.success) {
    throw new InvalidOutputError(provider, model, z.prettifyError(result.error));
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
