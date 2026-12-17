import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LLMAdapter } from './LLMAdapter';

describe('LLMAdapter', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('should send correct payload to LLM service and return definitions', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: {
          words: [
            {
              index: 1,
              word: 'apple',
              definitions: [
                {
                  text: 'A round fruit with firm white flesh',
                  partOfSpeech: 'noun',
                  tags: ['botany', 'food'],
                  levels: ['A1', 'A2'],
                },
                {
                  text: 'Something regarded as pleasant or desirable',
                  partOfSpeech: 'noun',
                  tags: ['figurative'],
                  levels: ['B2'],
                },
              ],
            },
          ],
        },
      }),
    });
    global.fetch = mockFetch;

    const adapter = new LLMAdapter({
      provider: 'mistral',
      model: 'mistral-large-latest',
      llmServiceUrl: 'http://llm:3003/api/v1/generate',
    });

    const result = await adapter.define('apple', 'en');

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, options] = mockFetch.mock.calls[0];
    expect(url).toBe('http://llm:3003/api/v1/generate');
    expect(options.method).toBe('POST');
    
    const parsedBody = JSON.parse(options.body);
    expect(parsedBody.provider).toBe('mistral');
    expect(parsedBody.prompt).toContain('apple');
    expect(parsedBody.prompt).toContain('en');
    expect(parsedBody.prompt).toContain('partOfSpeech');
    expect(parsedBody.prompt).toContain('levels');
    expect(parsedBody.prompt).toContain('Under NO circumstances should the target word or phrase');
    expect(parsedBody.serviceTier).toBe('standard');
    expect(parsedBody.jsonSchema.additionalProperties).toBe(false);
    expect(parsedBody.jsonSchema.properties.words.items.properties.index).toEqual({
      type: 'integer',
      description: '1-based index corresponding to the input word/phrase',
    });

    expect(result).toEqual([
      {
        text: 'A round fruit with firm white flesh',
        partOfSpeech: 'noun',
        tags: ['botany', 'food'],
        levels: ['A1', 'A2'],
      },
      {
        text: 'Something regarded as pleasant or desirable',
        partOfSpeech: 'noun',
        tags: ['figurative'],
        levels: ['B2'],
      },
    ]);
  });

  it('should throw error when LLM service returns non-ok status', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      text: async () => 'Internal Server Error in LLM',
    });

    const adapter = new LLMAdapter({
      provider: 'gemini',
      model: 'gemini-1.5-flash',
      llmServiceUrl: 'http://llm:3003/api/v1/generate',
    });

    await expect(adapter.define('test', 'en')).rejects.toThrow('LLM service error (500)');
  });

  it('should throw error when LLM service returns malformed data', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: {
          wrongField: 'no definitions',
        },
      }),
    });

    const adapter = new LLMAdapter({
      provider: 'mistral',
      model: 'mistral-large-latest',
      llmServiceUrl: 'http://llm:3003/api/v1/generate',
    });

    await expect(adapter.define('test', 'en')).rejects.toThrow();
  });

  it('should throw when the LLM answers for a word index that was not asked', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: { words: [{ index: 2, word: 'test', definitions: [] }] } }),
    });

    const adapter = new LLMAdapter({ provider: 'mistral', model: 'm', llmServiceUrl: 'http://llm:3003/api/v1/generate' });

    await expect(adapter.define('test', 'en')).rejects.toThrow('LLM answered for word index 2, but only 1 word(s) were asked');
  });

  it('should batch define multiple words in a single request to LLM service', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: {
          words: [
            {
              index: 1,
              word: 'dog',
              definitions: [
                {
                  text: 'A common domestic animal',
                  partOfSpeech: 'noun',
                  tags: ['common'],
                  levels: ['A1'],
                },
              ],
            },
            {
              index: 2,
              word: 'cat',
              definitions: [
                {
                  text: 'A small carnivorous mammal',
                  partOfSpeech: 'noun',
                  tags: ['common'],
                  levels: ['A1'],
                },
              ],
            },
          ],
        },
      }),
    });
    global.fetch = mockFetch;

    const adapter = new LLMAdapter({
      provider: 'mistral',
      model: 'mistral-large-latest',
      llmServiceUrl: 'http://llm:3003/api/v1/generate',
    });

    const results = await adapter.defineBatch(['dog', 'cat'], 'en');

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [, options] = mockFetch.mock.calls[0];
    const parsedBody = JSON.parse(options.body);
    expect(parsedBody.prompt).toContain('"dog"');
    expect(parsedBody.prompt).toContain('"cat"');

    expect(results).toHaveLength(2);
    expect(results[0][0].text).toBe('A common domestic animal');
    expect(results[1][0].text).toBe('A small carnivorous mammal');
  });
});
