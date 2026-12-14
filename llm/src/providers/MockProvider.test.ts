import { describe, expect, it } from 'vitest';
import { MockProvider } from './MockProvider';

describe('MockProvider', () => {
  it('should return mock definitions when jsonFormat mentions definitions', async () => {
    const provider = new MockProvider();
    const result = await provider.generate({
      prompt: 'hello',
      model: 'test-model',
      jsonFormat: 'definitions format',
    });

    expect(result).toHaveProperty('definitions');
    expect(Array.isArray(result.definitions)).toBe(true);
    expect(result.definitions.length).toBeGreaterThan(0);
  });

  it('should return mock words when jsonFormat mentions words', async () => {
    const provider = new MockProvider();
    const result = await provider.generate({
      prompt: 'give me 3 words in en',
      model: 'test-model',
      jsonFormat: 'words format',
    });

    expect(result).toHaveProperty('words');
    expect(Array.isArray(result.words)).toBe(true);
    expect(result.words.length).toBe(3);
  });

  it('should return filteredDefinitions when jsonFormat mentions filteredDefinitions', async () => {
    const provider = new MockProvider();
    const result = await provider.generate({
      prompt: 'filter definitions: ["def 1", "def 2"]',
      model: 'test-model',
      jsonFormat: 'filteredDefinitions format',
    });

    expect(result).toHaveProperty('filteredDefinitions');
    expect(Array.isArray(result.filteredDefinitions)).toBe(true);
    expect(result.filteredDefinitions).toEqual(['def 1', 'def 2']);
  });

  it('should mask target word with *** in filteredDefinitions', async () => {
    const provider = new MockProvider();
    const result = await provider.generate({
      prompt: 'Target word: "dog"\nDefinitions: ["hot dog is delicious", "A dog barking"]',
      model: 'test-model',
      jsonFormat: 'filteredDefinitions format',
    });

    expect(result).toHaveProperty('filteredDefinitions');
    expect(result.filteredDefinitions).toEqual(['hot *** is delicious', 'A *** barking']);
  });

  it('should return generic mock response when format does not mention definitions', async () => {
    const provider = new MockProvider();
    const result = await provider.generate({
      prompt: 'give me an answer',
      model: 'test-model',
      jsonFormat: 'generic format',
    });

    expect(result).toHaveProperty('mock', true);
    expect(result).toHaveProperty('model', 'test-model');
  });

  it('should generate full dictionary entries for single-request / Batch API schema', async () => {
    const provider = new MockProvider();
    const result = (await provider.generate({
      prompt:
        'Build a learner\'s dictionary of exactly 3 unique words in language "en" strictly for CEFR proficiency level "A2". Do not include any of the following words: apple.',
      model: 'mock',
      jsonFormat: {
        type: 'object',
        properties: {
          words: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                word: { type: 'string' },
                definitions: {
                  type: 'array',
                  minItems: 3,
                  maxItems: 3,
                  items: {
                    type: 'object',
                    properties: {
                      text: { type: 'string' },
                      translations: {
                        type: 'object',
                        properties: { ru: { type: 'string' }, de: { type: 'string' } },
                        required: ['ru', 'de'],
                      },
                    },
                    required: ['text', 'translations'],
                  },
                },
              },
              required: ['word', 'definitions'],
            },
          },
        },
        required: ['words'],
      },
    })) as { words: Array<{ word: string; definitions: Array<{ text: string; translations: Record<string, string> }> }> };

    expect(result.words).toHaveLength(3);
    expect(result.words.map((w) => w.word)).toEqual(['banana', 'orange', 'water']);
    for (const item of result.words) {
      expect(item.definitions).toHaveLength(3);
      for (const def of item.definitions) {
        expect(def.text).toContain('***');
        expect(def.translations).toEqual({
          ru: expect.stringContaining('[ru]'),
          de: expect.stringContaining('[de]'),
        });
      }
    }
  });
});
