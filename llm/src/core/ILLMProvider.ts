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
