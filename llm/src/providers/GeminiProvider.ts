import {
  FinishReason,
  type GenerateContentResponse,
  GoogleGenAI,
  type InlinedRequest,
  JobState,
  ServiceTier,
} from '@google/genai';
import {
  type BatchRequestInput,
  type BatchStatus,
  type GenerateOptions,
  type ILLMProvider,
  type JsonSchema,
  type ModelInfo,
  OutputTruncatedError,
  parseJsonContent,
} from '../core/ILLMProvider';

const RUNNING_STATES = new Set<JobState | undefined>([
  JobState.JOB_STATE_UNSPECIFIED,
  JobState.JOB_STATE_QUEUED,
  JobState.JOB_STATE_PENDING,
  JobState.JOB_STATE_RUNNING,
  JobState.JOB_STATE_UPDATING,
  JobState.JOB_STATE_PAUSED,
  JobState.JOB_STATE_CANCELLING,
  undefined,
]);

function promptWithSchema(prompt: string, jsonSchema: JsonSchema): string {
  return `${prompt}\n\nYou must return the result strictly as valid JSON conforming to the following JSON Schema:\n${JSON.stringify(jsonSchema, null, 2)}`;
}

export interface GeminiConfig {
  apiKey: string;
  requestTimeoutMs: number;
  retryAttempts: number;
}

export class GeminiProvider implements ILLMProvider {
  private ai: GoogleGenAI;

  constructor(config: GeminiConfig) {
    this.ai = new GoogleGenAI({
      apiKey: config.apiKey,
      httpOptions: {
        // Flex requests may wait in a queue for minutes
        timeout: config.requestTimeoutMs,
        // Flex has no server-side fallback: 429/503 when capacity is short must be retried by the client
        retryOptions: { attempts: config.retryAttempts },
      },
    });
  }

  private parseResponse(response: GenerateContentResponse, model: string): unknown {
    if (response.candidates?.[0]?.finishReason === FinishReason.MAX_TOKENS) {
      throw new OutputTruncatedError('gemini', model);
    }
    const responseText = response.text;
    if (!responseText) {
      throw new Error('Unexpected empty response from Gemini API');
    }
    return parseJsonContent('gemini', model, responseText);
  }

  async generate(options: GenerateOptions): Promise<unknown> {
    const response = await this.ai.models.generateContent({
      model: options.model,
      contents: promptWithSchema(options.prompt, options.jsonSchema),
      config: {
        responseMimeType: 'application/json',
        responseJsonSchema: options.jsonSchema,
        serviceTier: options.serviceTier === 'flex' ? ServiceTier.FLEX : ServiceTier.STANDARD,
      },
    });
    return this.parseResponse(response, options.model);
  }

  async getModelInfo(model: string): Promise<ModelInfo> {
    const info = await this.ai.models.get({ model });
    if (!info.outputTokenLimit) {
      throw new Error(`Gemini API did not report an output token limit for model "${model}".`);
    }
    return { outputTokenLimit: info.outputTokenLimit };
  }

  async createBatch(model: string, requests: BatchRequestInput[]): Promise<string> {
    const src: InlinedRequest[] = requests.map((request) => ({
      contents: [{ role: 'user', parts: [{ text: promptWithSchema(request.prompt, request.jsonSchema) }] }],
      config: {
        responseMimeType: 'application/json',
        responseJsonSchema: request.jsonSchema,
      },
    }));
    const job = await this.ai.batches.create({ model, src, config: { displayName: `preset-${Date.now()}` } });
    if (!job.name) {
      throw new Error('Gemini API created a batch job without a name.');
    }
    // The model is needed again to word truncation errors; keep it in the id
    return `${job.name}|${model}`;
  }

  async getBatch(id: string): Promise<BatchStatus> {
    const [name, model] = id.split('|');
    const job = await this.ai.batches.get({ name });
    if (RUNNING_STATES.has(job.state)) {
      return { state: 'running' };
    }
    if (job.state !== JobState.JOB_STATE_SUCCEEDED && job.state !== JobState.JOB_STATE_PARTIALLY_SUCCEEDED) {
      return { state: 'failed', error: `Gemini batch ${name} ended in ${job.state}: ${job.error?.message ?? 'no details'}` };
    }
    const responses = job.dest?.inlinedResponses ?? [];
    return {
      state: 'succeeded',
      results: responses.map((item) => {
        if (item.error || !item.response) {
          return { error: item.error?.message ?? 'Gemini batch request returned no response' };
        }
        try {
          return { data: this.parseResponse(item.response, model) };
        } catch (err: unknown) {
          return { error: err instanceof Error ? err.message : String(err) };
        }
      }),
    };
  }
}
