import { beforeEach, describe, expect, it, vi } from 'vitest';

const { generateContent, getModel, createBatch, getBatch } = vi.hoisted(() => ({
  generateContent: vi.fn(),
  getModel: vi.fn(),
  createBatch: vi.fn(),
  getBatch: vi.fn(),
}));

vi.mock('@google/genai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@google/genai')>();
  return {
    ...actual,
    // biome-ignore lint/complexity/useArrowFunction: the SDK class is called with `new`
    GoogleGenAI: vi.fn().mockImplementation(function () {
      return { models: { generateContent, get: getModel }, batches: { create: createBatch, get: getBatch } };
    }),
  };
});

const GEMINI_CONFIG = { apiKey: 'test-key', requestTimeoutMs: 900000, retryAttempts: 5 };

import { InvalidOutputError, OutputTruncatedError } from '../core/ILLMProvider';
import { GeminiProvider } from './GeminiProvider';

const WORDS_SCHEMA = {
  type: 'object',
  properties: { words: { type: 'array', items: { type: 'string' } } },
  required: ['words'],
  additionalProperties: false,
};

describe('GeminiProvider', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('sends the flex service tier, strict responseJsonSchema, and the exact model, and parses JSON', async () => {
    generateContent.mockResolvedValue({ candidates: [{ finishReason: 'STOP' }], text: '{"words":["apple"]}' });

    const result = await new GeminiProvider(GEMINI_CONFIG).generate({
      prompt: 'Words',
      model: 'gemini-3.1-flash-lite',
      jsonSchema: WORDS_SCHEMA,
      serviceTier: 'flex',
    });

    expect(result).toEqual({ words: ['apple'] });
    expect(generateContent).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'gemini-3.1-flash-lite',
        config: expect.objectContaining({
          serviceTier: 'flex',
          responseMimeType: 'application/json',
          responseJsonSchema: WORDS_SCHEMA,
        }),
      })
    );
  });

  it('uses the standard tier when it is asked for', async () => {
    generateContent.mockResolvedValue({ candidates: [{ finishReason: 'STOP' }], text: '{"words":[]}' });

    await new GeminiProvider(GEMINI_CONFIG).generate({ prompt: 'p', model: 'm', jsonSchema: WORDS_SCHEMA, serviceTier: 'standard' });

    expect(generateContent.mock.calls[0][0].config.serviceTier).toBe('standard');
  });

  it('throws OutputTruncatedError when the response hit the output token limit', async () => {
    generateContent.mockResolvedValue({ candidates: [{ finishReason: 'MAX_TOKENS' }], text: '{"words":["app' });

    await expect(
      new GeminiProvider(GEMINI_CONFIG).generate({ prompt: 'p', model: 'gemini-3.1-flash-lite', jsonSchema: WORDS_SCHEMA, serviceTier: 'standard' })
    ).rejects.toBeInstanceOf(OutputTruncatedError);
  });

  it('reports the output token limit of the model', async () => {
    getModel.mockResolvedValue({ outputTokenLimit: 65536 });

    await expect(new GeminiProvider(GEMINI_CONFIG).getModelInfo('gemini-3.1-flash-lite')).resolves.toEqual({ outputTokenLimit: 65536 });
    expect(getModel).toHaveBeenCalledWith({ model: 'gemini-3.1-flash-lite' });
  });

  it('throws InvalidOutputError when the answer is not JSON', async () => {
    generateContent.mockResolvedValue({ candidates: [{ finishReason: 'STOP' }], text: '```json\n{"words":[]}\n```' });

    await expect(
      new GeminiProvider(GEMINI_CONFIG).generate({ prompt: 'p', model: 'm', jsonSchema: WORDS_SCHEMA, serviceTier: 'standard' })
    ).rejects.toBeInstanceOf(InvalidOutputError);
  });

  it('submits a batch with strict responseJsonSchema and reads results in request order', async () => {
    createBatch.mockResolvedValue({ name: 'batches/123' });
    const provider = new GeminiProvider(GEMINI_CONFIG);
    const schema = {
      type: 'object',
      properties: { n: { type: 'number' } },
      required: ['n'],
      additionalProperties: false,
    };
    const id = await provider.createBatch('gemini-3.1-flash-lite', [
      { prompt: 'one', jsonSchema: schema },
      { prompt: 'two', jsonSchema: WORDS_SCHEMA },
    ]);

    expect(createBatch.mock.calls[0][0]).toMatchObject({
      model: 'gemini-3.1-flash-lite',
      src: [
        {
          config: {
            responseMimeType: 'application/json',
            responseJsonSchema: schema,
          },
        },
        { config: { responseMimeType: 'application/json', responseJsonSchema: WORDS_SCHEMA } },
      ],
    });

    getBatch.mockResolvedValueOnce({ state: 'JOB_STATE_RUNNING' });
    await expect(provider.getBatch(id)).resolves.toEqual({ state: 'running' });

    getBatch.mockResolvedValueOnce({
      state: 'JOB_STATE_SUCCEEDED',
      dest: {
        inlinedResponses: [
          { response: { candidates: [{ finishReason: 'STOP' }], text: '{"n":1}' } },
          { response: { candidates: [{ finishReason: 'MAX_TOKENS' }], text: '{"n":' } },
        ],
      },
    });
    const status = await provider.getBatch(id);
    expect(getBatch).toHaveBeenLastCalledWith({ name: 'batches/123' });
    expect(status).toMatchObject({ state: 'succeeded', results: [{ data: { n: 1 } }, { error: expect.stringContaining('cut off') }] });
  });

  it('reports a failed batch', async () => {
    getBatch.mockResolvedValue({ state: 'JOB_STATE_EXPIRED' });
    await expect(new GeminiProvider(GEMINI_CONFIG).getBatch('batches/1|m')).resolves.toMatchObject({ state: 'failed' });
  });
});
