import { Mistral } from '@mistralai/mistralai';
import type { ResponseFormat } from '@mistralai/mistralai/models/components';
import { z } from 'zod';
import { env } from '../core/env';
import {
  type BatchRequestInput,
  type BatchRequestResult,
  type BatchStatus,
  type GenerateOptions,
  type ILLMProvider,
  type JsonSchema,
  type ModelInfo,
  OutputTruncatedError,
  parseJsonContent,
} from '../core/ILLMProvider';

function chatMessages(prompt: string, jsonSchema: JsonSchema) {
  const systemPrompt = `You must provide your response strictly as valid JSON matching the following JSON Schema:\n${JSON.stringify(jsonSchema, null, 2)}\nDo not return any extra explanation, markdown code blocks, or text outside the JSON.`;
  return [
    { role: 'system' as const, content: systemPrompt },
    { role: 'user' as const, content: prompt },
  ];
}

function buildSdkResponseFormat(jsonSchema: JsonSchema): ResponseFormat {
  return {
    type: 'json_schema',
    jsonSchema: { name: 'structured_response', strict: true, schemaDefinition: jsonSchema },
  };
}

/** The batch endpoint takes the raw REST body, so the response format is spelled in snake_case. */
function buildBatchRawResponseFormat(jsonSchema: JsonSchema): Record<string, unknown> {
  return {
    type: 'json_schema',
    json_schema: { name: 'structured_response', strict: true, schema: jsonSchema },
  };
}

/** One line of a Mistral batch output: a chat completion response for one request. */
const BatchOutputSchema = z.object({
  custom_id: z.string(),
  response: z
    .object({
      status_code: z.number(),
      body: z.object({
        choices: z
          .array(
            z.object({
              finish_reason: z.string().nullish(),
              message: z.object({ content: z.unknown() }).nullish(),
            })
          )
          .nullish(),
      }).passthrough(),
    })
    .nullish(),
  error: z.unknown().nullish(),
});

export class MistralProvider implements ILLMProvider {
  private client: Mistral;

  constructor() {
    const apiKey = env.MISTRAL_API_KEY;
    this.client = new Mistral({ apiKey });
  }

  private parseChoice(choice: { finishReason?: string | null; content: unknown } | undefined, model: string): unknown {
    if (choice?.finishReason === 'length') {
      throw new OutputTruncatedError('mistral', model);
    }
    if (typeof choice?.content !== 'string') {
      throw new Error('Unexpected response format from Mistral API');
    }
    return parseJsonContent('mistral', model, choice.content);
  }

  async generate(options: GenerateOptions): Promise<unknown> {
    if (options.serviceTier === 'flex') {
      console.warn(`Mistral has no Flex inference; model "${options.model}" runs at the standard tier.`);
    }

    const response = await this.client.chat.complete({
      model: options.model,
      messages: chatMessages(options.prompt, options.jsonSchema),
      responseFormat: buildSdkResponseFormat(options.jsonSchema),
    });

    const choice = response.choices?.[0];
    return this.parseChoice(
      choice ? { finishReason: choice.finishReason, content: choice.message?.content } : undefined,
      options.model
    );
  }

  /** Mistral has no separate output limit: a response may fill the model's context window. */
  async getModelInfo(model: string): Promise<ModelInfo> {
    const info = await this.client.models.retrieve({ modelId: model });
    if (!info.maxContextLength) {
      throw new Error(`Mistral API did not report a context length for model "${model}".`);
    }
    return { outputTokenLimit: info.maxContextLength };
  }

  async createBatch(model: string, requests: BatchRequestInput[]): Promise<string> {
    const job = await this.client.batch.jobs.create({
      model,
      endpoint: '/v1/chat/completions',
      requests: requests.map((request, index) => ({
        customId: String(index),
        body: {
          messages: chatMessages(request.prompt, request.jsonSchema),
          response_format: buildBatchRawResponseFormat(request.jsonSchema),
        },
      })),
    });
    return `${job.id}|${model}`;
  }

  async getBatch(id: string): Promise<BatchStatus> {
    const [jobId, model] = id.split('|');
    const job = await this.client.batch.jobs.get({ jobId, inline: true });
    if (job.status === 'QUEUED' || job.status === 'RUNNING' || job.status === 'CANCELLATION_REQUESTED') {
      return { state: 'running' };
    }
    if (job.status !== 'SUCCESS') {
      const details = job.errors.map((e) => e.message).join('; ');
      return { state: 'failed', error: `Mistral batch ${jobId} ended in ${job.status}${details ? `: ${details}` : ''}` };
    }

    const rawOutputs = job.outputs ?? (job.outputFile ? await this.downloadJsonl(job.outputFile) : []);
    const results: BatchRequestResult[] = Array.from({ length: job.totalRequests }, () => ({
      error: 'Mistral batch returned no output for this request',
    }));
    for (const raw of rawOutputs) {
      const parsed = BatchOutputSchema.safeParse(raw);
      if (!parsed.success) continue;
      const index = Number(parsed.data.custom_id);
      const { response, error } = parsed.data;
      if (error || !response || response.status_code !== 200) {
        results[index] = { error: `Mistral batch request failed: ${JSON.stringify(error ?? response)}` };
        continue;
      }
      const choice = response.body.choices?.[0];
      try {
        results[index] = {
          data: this.parseChoice(
            choice ? { finishReason: choice.finish_reason, content: choice.message?.content } : undefined,
            model
          ),
        };
      } catch (err: unknown) {
        results[index] = { error: err instanceof Error ? err.message : String(err) };
      }
    }
    return { state: 'succeeded', results };
  }

  private async downloadJsonl(fileId: string): Promise<unknown[]> {
    const stream = await this.client.files.download({ fileId });
    const text = await new Response(stream).text();
    return text
      .split('\n')
      .filter((line) => line.trim())
      .map((line) => JSON.parse(line));
  }
}
