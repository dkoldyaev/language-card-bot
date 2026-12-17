import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LLMAdapter } from './LLMAdapter';

describe('LLMAdapter', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('should translate array of texts via LLM service', async () => {
    const mockResponse = {
      ok: true,
      json: vi.fn().mockResolvedValue({
        data: {
          translations: ['Кот', 'Собака'],
        },
      }),
    };
    vi.mocked(fetch).mockResolvedValue(mockResponse as unknown as Response);

    const adapter = new LLMAdapter({
      provider: 'mock',
      model: 'test-model',
      llmServiceUrl: 'http://llm:3003/api/v1/generate',
    });

    const result = await adapter.translate(['Cat', 'Dog'], 'en', 'ru');

    expect(result).toEqual(['Кот', 'Собака']);
    expect(fetch).toHaveBeenCalledTimes(1);
    const requestInit = vi.mocked(fetch).mock.calls[0][1] as RequestInit;
    const calledBody = JSON.parse(String(requestInit.body));
    expect(calledBody.prompt).toContain('"Cat"');
    expect(calledBody.prompt).toContain('"Dog"');
    expect(calledBody.serviceTier).toBe('standard');
    expect(calledBody.jsonSchema).toEqual({
      type: 'object',
      properties: {
        translations: {
          type: 'array',
          items: { type: 'string' },
          description: 'The translated texts in the target language in the exact same order',
        },
      },
      required: ['translations'],
      additionalProperties: false,
    });
  });

  it('should throw when the LLM returns a different number of translations', async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ data: { translations: ['Кот'] } }),
    } as unknown as Response);

    const adapter = new LLMAdapter({ provider: 'mock', model: 'test-model', llmServiceUrl: 'http://llm:3003/api/v1/generate' });

    await expect(adapter.translate(['Cat', 'Dog'], 'en', 'ru')).rejects.toThrow('LLM returned 1 translation(s) for 2 text(s)');
  });

  it('should return empty array for empty input', async () => {
    const adapter = new LLMAdapter({
      provider: 'mock',
      model: 'test-model',
      llmServiceUrl: 'http://llm:3003/api/v1/generate',
    });

    const result = await adapter.translate([], 'en', 'ru');
    expect(result).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('should throw error when LLM service fails', async () => {
    const mockResponse = {
      ok: false,
      status: 500,
      text: vi.fn().mockResolvedValue('Internal Error'),
    };
    vi.mocked(fetch).mockResolvedValue(mockResponse as unknown as Response);

    const adapter = new LLMAdapter({
      provider: 'mock',
      model: 'test-model',
      llmServiceUrl: 'http://llm:3003/api/v1/generate',
    });

    await expect(adapter.translate(['Cat'], 'en', 'ru')).rejects.toThrow(
      'LLM service error (500): Internal Error'
    );
  });
});
