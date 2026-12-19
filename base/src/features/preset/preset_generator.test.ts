import type { Preset, PrismaClient } from '@prisma/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type mockDeep, mockReset } from 'vitest-mock-extended';
import { prisma } from '../../prisma';
import {
  fetchDefinitionsBatchFromDefiner,
  fetchTranslationsFromTranslator,
  fetchWordsFromLLM,
  filterDefinitionsBatchWithLLM,
  filterDefinitionsWithLLM,
  flexWarnings,
  generatePreset,
  planDictionaryRequests,
  resolvePresetServices,
} from './preset_generator.service';

vi.mock('../../prisma');

// LLM generate calls go through undici's fetch (for long timeouts); route them into the global fetch mock
vi.mock('undici', async (importOriginal) => ({
  ...(await importOriginal<typeof import('undici')>()),
  fetch: (url: string, init: RequestInit) => global.fetch(url, init),
}));

const TEST_LLM = { provider: 'mock', model: 'test-model', serviceTier: 'standard', batch: false } as const;
const TEST_DEFINER = { app: 'mock', llm: null, llmMode: 'standard' } as const;
/** The Definer's answer for these definition texts, one list per word. */
const definerItems = (lists: string[][]) =>
  lists.map((texts) => texts.map((text) => ({ text, tags: [], partOfSpeech: null, levels: [] })));
const TEST_TRANSLATOR = { app: 'mock', llm: null, llmMode: 'standard' } as const;

const prismaMock = prisma as unknown as ReturnType<typeof mockDeep<PrismaClient>>;

// Mock global fetch
const originalFetch = global.fetch;

describe('Preset Generator Service', () => {
  beforeEach(() => {
    mockReset(prismaMock);
    vi.restoreAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  describe('fetchWordsFromLLM', () => {
    it('should call LLM endpoint and return lowercase non-empty words', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          data: {
            words: ['Apple', 'Banana', 'ORANGE', ''],
          },
        }),
      } as Response);

      const words = await fetchWordsFromLLM({
        llm: TEST_LLM,
        language: 'en',
        level: 'A1',
        count: 3,
      });

      expect(words).toEqual(['apple', 'banana', 'orange']);
      expect(global.fetch).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: expect.stringContaining('A1'),
        })
      );
    });

    it('should handle LLM API error', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        text: async () => JSON.stringify({ error: 'INTERNAL', message: 'provider is down' }),
      } as Response);

      await expect(
        fetchWordsFromLLM({
          llm: TEST_LLM,
          language: 'en',
          count: 5,
        })
      ).rejects.toThrow('LLM service error (500 INTERNAL): provider is down');
    });

    it('should reject an answer that does not match the schema', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ data: { words: 'apple' } }),
      } as Response);

      await expect(fetchWordsFromLLM({ llm: TEST_LLM, language: 'en', count: 1 })).rejects.toThrow();
    });

    it('sends a strict JSON Schema generated from the answer schema', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ data: { words: [] } }),
      } as Response);

      await fetchWordsFromLLM({ llm: TEST_LLM, language: 'en', count: 1 });

      const body = JSON.parse((vi.mocked(global.fetch).mock.calls[0][1] as RequestInit).body as string);
      expect(body).toEqual({
        prompt: expect.any(String),
        provider: 'mock',
        model: 'test-model',
        serviceTier: 'standard',
        jsonSchema: {
          type: 'object',
          properties: { words: { type: 'array', items: { type: 'string' }, description: 'List of words' } },
          required: ['words'],
          additionalProperties: false,
        },
      });
    });
  });

  describe('fetchDefinitionsBatchFromDefiner', () => {
    it('should call definer endpoint with batch texts and return array of definitions', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          definitions: [
            [{ text: 'Definition 1 for apple', tags: [], partOfSpeech: 'noun', levels: ['A1'] }],
            [{ text: 'Definition 1 for banana', tags: [], partOfSpeech: null, levels: [] }],
          ],
        }),
      } as Response);

      const batchDefs = await fetchDefinitionsBatchFromDefiner(['apple', 'banana'], 'en', TEST_DEFINER);
      expect(batchDefs).toEqual([
        ['Definition 1 for apple'],
        ['Definition 1 for banana'],
      ]);
      const body = JSON.parse((vi.mocked(global.fetch).mock.calls[0][1] as RequestInit).body as string);
      expect(body).toEqual({ language: 'en', texts: ['apple', 'banana'], definerApp: 'mock', llm: null, llmMode: 'standard' });
    });

    it('should reject a definer answer with a different number of words', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ definitions: [[]] }),
      } as Response);

      await expect(fetchDefinitionsBatchFromDefiner(['apple', 'banana'], 'en', TEST_DEFINER)).rejects.toThrow(
        'Definer API returned definitions for 1 text(s), expected 2'
      );
    });
  });

  describe('fetchTranslationsFromTranslator', () => {
    it('should call translator endpoint and return translations', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          translations: ['Красное яблоко', 'Зеленое яблоко'],
        }),
      } as Response);

      const translations = await fetchTranslationsFromTranslator({
        translator: TEST_TRANSLATOR,
        texts: ['Red apple', 'Green apple'],
        sourceLanguage: 'en',
        targetLanguage: 'ru',
      });

      expect(translations).toEqual(['Красное яблоко', 'Зеленое яблоко']);
      expect(global.fetch).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sourceLanguage: 'en',
            targetLanguage: 'ru',
            texts: ['Red apple', 'Green apple'],
            translatorApp: 'mock',
            llm: null,
            llmMode: 'standard',
          }),
        })
      );
    });

    it('should return empty array when texts is empty without calling fetch', async () => {
      global.fetch = vi.fn();
      const translations = await fetchTranslationsFromTranslator({
        translator: TEST_TRANSLATOR,
        texts: [],
        sourceLanguage: 'en',
        targetLanguage: 'ru',
      });
      expect(translations).toEqual([]);
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('should handle translator API error', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        text: async () => 'Translator failed',
      } as Response);

      await expect(
        fetchTranslationsFromTranslator({
          translator: TEST_TRANSLATOR,
          texts: ['Hello'],
          sourceLanguage: 'en',
          targetLanguage: 'ru',
        })
      ).rejects.toThrow('Translator API error (500): Translator failed');
    });

    it('should throw if translations count does not match texts count', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          translations: ['Only one'],
        }),
      } as Response);

      await expect(
        fetchTranslationsFromTranslator({
          translator: TEST_TRANSLATOR,
          texts: ['One', 'Two'],
          sourceLanguage: 'en',
          targetLanguage: 'ru',
        })
      ).rejects.toThrow('Translator API returned mismatched translations count: expected 2, got 1');
    });
  });

  describe('filterDefinitionsWithLLM', () => {
    it('should call LLM to filter definitions strictly by CEFR level and mask target word', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          data: {
            results: [{ word: 'dog', filteredDefinitions: ['A hot *** is a sausage in a bun'] }],
          },
        }),
      } as Response);

      const filtered = await filterDefinitionsWithLLM({
        llm: TEST_LLM,
        language: 'en',
        word: 'dog',
        definitions: ['A hot dog is a sausage in a bun', 'A highly sophisticated canine mammal of high complexity'],
        level: 'B2',
      });

      expect(filtered).toEqual(['A hot *** is a sausage in a bun']);
      const calledBody = JSON.parse((vi.mocked(global.fetch).mock.calls[0][1] as RequestInit).body);
      expect(calledBody.prompt).toContain('strictly "B2"');
      expect(calledBody.prompt).toContain('Mask the target word');
    });


    it('should return empty array if no definitions provided', async () => {
      const filtered = await filterDefinitionsWithLLM({
        llm: TEST_LLM,
        language: 'en',
        word: 'apple',
        definitions: [],
        level: 'A1',
      });

      expect(filtered).toEqual([]);
    });
  });

  describe('filterDefinitionsBatchWithLLM', () => {
    it('should call LLM to batch filter definitions for multiple words and mask target words', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          data: {
            results: [
              { word: 'dog', filteredDefinitions: ['A hot *** is a sausage in a bun'] },
              { word: 'apple', filteredDefinitions: ['A red edible fruit'] },
            ],
          },
        }),
      } as Response);

      const results = await filterDefinitionsBatchWithLLM({
        llm: TEST_LLM,
        language: 'en',
        level: 'B2',
        items: [
          { word: 'dog', definitions: [{ text: 'A hot dog is a sausage in a bun', translations: {} }] },
          { word: 'apple', definitions: ['A red edible fruit', 'A tech company'] },
        ],
      });

      expect(results).toEqual([
        { word: 'dog', filteredDefinitions: ['A hot *** is a sausage in a bun'] },
        { word: 'apple', filteredDefinitions: ['A red edible fruit'] },
      ]);
      const calledBody = JSON.parse((vi.mocked(global.fetch).mock.calls[0][1] as RequestInit).body);
      expect(calledBody.prompt).toContain('strictly "B2"');
      expect(calledBody.prompt).toContain('Mask the target word');
      expect(calledBody.prompt).toContain('Fix tautological or word-as-definition entries');
    });

    it('should filter out definitions that consist solely of asterisks or trivial placeholders', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          data: {
            results: [
              { word: 'cat', filteredDefinitions: ['***', 'A ***', 'A small furry animal that meows'] },
            ],
          },
        }),
      } as Response);

      const results = await filterDefinitionsBatchWithLLM({
        llm: TEST_LLM,
        language: 'en',
        level: 'A0',
        items: [{ word: 'cat', definitions: [{ text: 'cat', translations: {} }] }],
      });

      expect(results).toEqual([
        { word: 'cat', filteredDefinitions: ['A small furry animal that meows'] },
      ]);
    });

    it('should return empty array if no valid items provided', async () => {
      const results = await filterDefinitionsBatchWithLLM({
        llm: TEST_LLM,
        language: 'en',
        items: [{ word: 'apple', definitions: [] }],
      });

      expect(results).toEqual([]);
    });
  });

  describe('fetchWordsFromLLM with theme', () => {
    it('should include theme in prompt when theme is provided', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          data: {
            words: ['hotel', 'flight'],
          },
        }),
      } as Response);

      const words = await fetchWordsFromLLM({
        llm: TEST_LLM,
        language: 'en',
        level: 'B2',
        theme: 'travel',
        count: 2,
      });

      expect(words).toEqual(['hotel', 'flight']);
      const calledBody = JSON.parse((vi.mocked(global.fetch).mock.calls[0][1] as RequestInit).body);
      expect(calledBody.prompt).toContain('related to the theme/topic "travel"');
      expect(calledBody.prompt).toContain('strictly for CEFR proficiency level "B2"');
    });
  });

  describe('generatePreset', () => {
    it('should generate a new preset with wordsCount words and save it in DB', async () => {
      // Step 1: LLM returns 2 words ('water', 'apple')
      // Step 2 & 3: Definer & LLM filter definitions
      // Step 4: Translator translates definitions
      global.fetch = vi.fn().mockImplementation(async (_url: string, init: RequestInit | undefined) => {
        const body = JSON.parse(init.body);

        // Translator call
        if (body.texts && Array.isArray(body.texts) && !body.definerApp) {
          return {
            ok: true,
            json: async () => ({
              translations: body.texts.map((t: string) => `[${body.targetLanguage}] ${t}`),
            }),
          };
        }

        // LLM words generation
        if (body.prompt?.includes('unique words')) {
          return {
            ok: true,
            json: async () => ({
              data: { words: ['water', 'apple'] },
            }),
          };
        }

        // Definer
        if (body.definerApp) {
          const defsMap: Record<string, string[]> = {
            water: ['A clear liquid essential for life'],
            apple: ['A round edible fruit'],
          };
          return { ok: true, json: async () => ({ definitions: definerItems(body.texts.map((w: string) => defsMap[w] || [])) }) };
        }

        // LLM filter
        if (body.prompt?.includes('evaluate the following definitions')) {
          return {
            ok: true,
            json: async () => ({
              data: {
                results: [
                  { word: 'water', filteredDefinitions: ['Filtered definition'] },
                  { word: 'apple', filteredDefinitions: ['Filtered definition'] },
                ],
              },
            }),
          };
        }

        return {
          ok: true,
          json: async () => ({ data: {} }),
        };
      });

      prismaMock.preset.create.mockResolvedValue({
        id: 10,
        title: 'Preset EN (A1) - 2 words',
        description: 'Test Description',
        forLanguage: 'en',
        type: 'word-definition',
        body: [
          {
            word: 'water',
            definitions: [{ text: 'Filtered definition', translations: { ru: '[ru] Filtered definition' }, tags: [], levels: [] }],
          },
          {
            word: 'apple',
            definitions: [{ text: 'Filtered definition', translations: { ru: '[ru] Filtered definition' }, tags: [], levels: [] }],
          },
        ],
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-01'),
      } as unknown);

      const result = await generatePreset({
        images: false,
        language: 'en',
                levels: ['A1'],
        wordsCount: 2,
        description: 'Test Description',
      });

      expect(result.id).toBe(10);
      expect(result.forLanguage).toBe('en');
      expect(prismaMock.preset.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          forLanguage: 'en',
          type: 'word-definition',
          description: 'Test Description',
          body: [
            {
              word: 'water',
              definitions: [
                {
                  text: 'Filtered definition',
                  translations: expect.objectContaining({
                    ru: '[ru] Filtered definition',
                    es: '[es] Filtered definition',
                  }),
                  tags: [],
                  levels: [],
              },
              ],
            },
            {
              word: 'apple',
              definitions: [
                {
                  text: 'Filtered definition',
                  translations: expect.objectContaining({
                    ru: '[ru] Filtered definition',
                    es: '[es] Filtered definition',
                  }),
                  tags: [],
                  levels: [],
              },
              ],
            },
          ],
        }),
      });
    });

    it('should discard word if no definitions remain after filtering and repeat loop until wordsCount reached', async () => {
      let batchCount = 0;
      global.fetch = vi.fn().mockImplementation(async (_url: string, init: RequestInit | undefined) => {
        const body = JSON.parse(init.body);

        // Translator
        if (body.texts && Array.isArray(body.texts) && !body.definerApp) {
          return {
            ok: true,
            json: async () => ({
              translations: body.texts.map((t: string) => `[${body.targetLanguage}] ${t}`),
            }),
          };
        }

        // LLM words: first batch returns 'difficult_word', second batch returns 'simple_word'
        if (body.prompt?.includes('unique words')) {
          batchCount++;
          if (batchCount === 1) {
            return {
              ok: true,
              json: async () => ({ data: { words: ['difficult_word'] } }),
            };
          }
          return {
            ok: true,
            json: async () => ({ data: { words: ['simple_word'] } }),
          };
        }

        // Definer
        if (body.definerApp) {
          return { ok: true, json: async () => ({ definitions: definerItems(body.texts.map(() => ['Some definition'])) }) };
        }

        // LLM filter: difficult_word has no definitions <= A1, simple_word has 1
        if (body.prompt?.includes('evaluate the following definitions')) {
          if (body.prompt.includes('difficult_word')) {
            return {
              ok: true,
              json: async () => ({
                data: {
                  results: [{ word: 'difficult_word', filteredDefinitions: [] }],
                },
              }),
            };
          }
          return {
            ok: true,
            json: async () => ({
              data: {
                results: [{ word: 'simple_word', filteredDefinitions: ['Simple definition'] }],
              },
            }),
          };
        }

        return { ok: true, json: async () => ({ data: {} }) };
      });

      prismaMock.preset.create.mockResolvedValue({
        id: 11,
        title: 'Preset EN',
        description: null,
        forLanguage: 'en',
        type: 'word-definition',
        body: [{ word: 'simple_word', definitions: [{ text: 'Simple definition', translations: {}, tags: [], levels: [] }] }],
        createdAt: new Date(),
        updatedAt: new Date(),
      } as unknown);

      const result = await generatePreset({
        images: false,
        language: 'en',
        levels: ['A1'],
        wordsCount: 1,
      });

      expect(batchCount).toBe(2);
      expect(result.id).toBe(11);
      expect(prismaMock.preset.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          body: [
            {
              word: 'simple_word',
              definitions: [
                {
                  text: 'Simple definition',
                  translations: expect.any(Object),
                  tags: [],
                  levels: [],
                },
              ],
            },
          ],
        }),
      });
    });

    it('should add new words to an existing preset, excluding its words in the request and discarding them if returned', async () => {
      // Existing preset has 'apple' with ['definition 1']
      prismaMock.preset.findUnique.mockResolvedValue({
        id: 5,
        title: 'Existing Preset',
        forLanguage: 'en',
        type: 'word-definition',
        body: [
          { word: 'apple', definitions: [{ text: 'definition 1', translations: {}, tags: [], levels: [] }] },
        ],
        createdAt: new Date(),
        updatedAt: new Date(),
      } as unknown);

      let llmCall = 0;
      const wordPrompts: string[] = [];
      global.fetch = vi.fn().mockImplementation(async (_url: string, init: RequestInit | undefined) => {
        const body = JSON.parse(init.body);
        if (body.prompt?.includes('Generate a list of')) wordPrompts.push(body.prompt);

        // Translator
        if (body.texts && Array.isArray(body.texts) && !body.definerApp) {
          return {
            ok: true,
            json: async () => ({
              translations: body.texts.map((t: string) => `[${body.targetLanguage}] ${t}`),
            }),
          };
        }

        if (body.prompt?.includes('unique words')) {
          llmCall++;
          if (llmCall === 1) {
            return { ok: true, json: async () => ({ data: { words: ['apple', 'banana'] } }) };
          }
          return { ok: true, json: async () => ({ data: { words: ['orange'] } }) };
        }

        if (body.definerApp) {

          const defsMap: Record<string, string[]> = {

            apple: ['definition 1'],

            banana: ['yellow fruit'],

            orange: ['orange fruit'],

          };

          return { ok: true, json: async () => ({ definitions: definerItems(body.texts.map((w: string) => defsMap[w] || [])) }) };

        }

        if (body.prompt?.includes('evaluate the following definitions')) {
          const results: unknown[] = [];
          if (body.prompt.includes('banana')) {
            results.push({ word: 'banana', filteredDefinitions: ['yellow fruit'] });
          }
          if (body.prompt.includes('orange')) {
            results.push({ word: 'orange', filteredDefinitions: ['orange fruit'] });
          }
          if (body.prompt.includes('apple')) {
            results.push({ word: 'apple', filteredDefinitions: ['definition 1'] });
          }
          return {
            ok: true,
            json: async () => ({
              data: { results },
            }),
          };
        }

        return { ok: true, json: async () => ({ data: {} }) };
      });

      prismaMock.preset.update.mockResolvedValue({
        id: 5,
        title: 'Existing Preset',
        forLanguage: 'en',
        type: 'word-definition',
        body: [
          {
            word: 'apple',
            definitions: [{ text: 'definition 1', translations: { ru: '[ru] definition 1' }, tags: [], levels: [] }],
          },
          {
            word: 'banana',
            definitions: [{ text: 'yellow fruit', translations: { ru: '[ru] yellow fruit' }, tags: [], levels: [] }],
          },
          {
            word: 'orange',
            definitions: [{ text: 'orange fruit', translations: { ru: '[ru] orange fruit' }, tags: [], levels: [] }],
          },
        ],
        createdAt: new Date(),
        updatedAt: new Date(),
      } as unknown);

      const result = await generatePreset({
        images: false,
        language: 'en',
        presetId: 5,
        wordsCount: 2,
        levels: ['A1'],
      });

      expect(prismaMock.preset.update).toHaveBeenCalledWith({
        where: { id: 5 },
        data: {
          body: [
            {
              word: 'apple',
              definitions: [
                {
                  text: 'definition 1',
                  translations: expect.objectContaining({
                    ru: '[ru] definition 1',
                  }),
                  tags: [],
                  levels: [],
              },
              ],
            },
            {
              word: 'banana',
              definitions: [
                {
                  text: 'yellow fruit',
                  translations: expect.objectContaining({
                    ru: '[ru] yellow fruit',
                  }),
                  tags: [],
                  levels: [],
              },
              ],
            },
            {
              word: 'orange',
              definitions: [
                {
                  text: 'orange fruit',
                  translations: expect.objectContaining({
                    ru: '[ru] orange fruit',
                  }),
                  tags: [],
                  levels: [],
              },
              ],
            },
          ],
        },
      });
      expect(result.id).toBe(5);
      expect(wordPrompts.length).toBeGreaterThan(0);
      for (const prompt of wordPrompts) {
        expect(prompt).toMatch(/Do not include any of the following words: apple\b/);
      }
    });

    it('should throw error if presetId does not exist', async () => {
      prismaMock.preset.findUnique.mockResolvedValue(null);

      await expect(
        generatePreset({
          images: false,
          language: 'en',
          presetId: 999,
        })
      ).rejects.toThrow('Preset with ID 999 not found');
    });

    it('should generate a preset with theme in title and description', async () => {
      global.fetch = vi.fn().mockImplementation(async (_url: string, init: RequestInit | undefined) => {
        const body = JSON.parse(init.body);

        // Translator
        if (body.texts && Array.isArray(body.texts) && !body.definerApp) {
          return {
            ok: true,
            json: async () => ({
              translations: body.texts.map((t: string) => `[${body.targetLanguage}] ${t}`),
            }),
          };
        }

        if (body.prompt?.includes('unique words')) {
          return { ok: true, json: async () => ({ data: { words: ['pizza'] } }) };
        }
        if (body.definerApp) {
          return { ok: true, json: async () => ({ definitions: definerItems(body.texts.map(() => ['A pizza is delicious Italian dish'])) }) };
        }
        if (body.prompt?.includes('evaluate the following definitions')) {
          return {
            ok: true,
            json: async () => ({
              data: {
                results: [{ word: 'pizza', filteredDefinitions: ['A *** is delicious Italian dish'] }],
              },
            }),
          };
        }
        return { ok: true, json: async () => ({ data: {} }) };
      });

      prismaMock.preset.create.mockResolvedValue({
        id: 20,
        title: 'Preset EN - food (B2) - 1 words',
        description: 'Theme: food',
        forLanguage: 'en',
        type: 'word-definition',
        body: [
          {
            word: 'pizza',
            definitions: [{ text: 'A *** is delicious Italian dish', translations: {}, tags: [], levels: [] }],
          },
        ],
        createdAt: new Date(),
        updatedAt: new Date(),
      } as unknown);

      const result = await generatePreset({
        images: false,
        language: 'en',
                levels: ['B2'],
        theme: 'food',
        wordsCount: 1,
      });

      expect(prismaMock.preset.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          title: 'Preset EN - food (B2) - 1 words',
          description: 'Theme: food',
          forLanguage: 'en',
          body: [
            {
              word: 'pizza',
              definitions: [
                {
                  text: 'A *** is delicious Italian dish',
                  translations: expect.any(Object),
                  tags: [],
                  levels: [],
                },
              ],
            },
          ],
        }),
      });
      expect(result.id).toBe(20);
    });

    it('should exclude words provided in options.excludedWords and not include them in the preset', async () => {
      global.fetch = vi.fn().mockImplementation(async (_url: string, init: RequestInit | undefined) => {
        const body = JSON.parse(init.body);

        // Translator
        if (body.texts && Array.isArray(body.texts) && !body.definerApp) {
          return {
            ok: true,
            json: async () => ({
              translations: body.texts.map((t: string) => `[${body.targetLanguage}] ${t}`),
            }),
          };
        }

        if (body.prompt?.includes('unique words')) {
          expect(body.prompt).toContain('water');
          return {
            ok: true,
            json: async () => ({
              data: { words: ['water', 'bread'] },
            }),
          };
        }

        if (body.definerApp) {

          const defsMap: Record<string, string[]> = {

            bread: ['A food made of flour and water baked'],

            water: ['Clear liquid'],

          };

          return { ok: true, json: async () => ({ definitions: definerItems(body.texts.map((w: string) => defsMap[w] || [])) }) };

        }

        if (body.prompt?.includes('evaluate the following definitions')) {
          return {
            ok: true,
            json: async () => ({
              data: {
                results: [
                  { word: 'bread', filteredDefinitions: ['A food made of flour and *** baked'] },
                ],
              },
            }),
          };
        }

        return { ok: true, json: async () => ({ data: {} }) };
      });

      prismaMock.preset.create.mockResolvedValue({
        id: 25,
        title: 'Preset EN (A1) - 1 words',
        description: null,
        forLanguage: 'en',
        type: 'word-definition',
        body: [
          {
            word: 'bread',
            definitions: [{ text: 'A food made of flour and *** baked', translations: {}, tags: [], levels: [] }],
          },
        ],
        createdAt: new Date(),
        updatedAt: new Date(),
      } as unknown);

      const result = await generatePreset({
        images: false,
        language: 'en',
        levels: ['A1'],
        wordsCount: 1,
        excludedWords: ['water'],
      });

      expect(prismaMock.preset.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          body: [
            {
              word: 'bread',
              definitions: [
                {
                  text: 'A food made of flour and *** baked',
                  translations: expect.any(Object),
                  tags: [],
                  levels: [],
                },
              ],
            },
          ],
        }),
      });
      expect(result.body).toEqual([
        {
          word: 'bread',
          definitions: [{ text: 'A food made of flour and *** baked', translations: {}, tags: [], levels: [] }],
        },
      ]);
    });

    it('should translate definitions into only specified translationLanguages when provided', async () => {
      const translatedTargetLangs: string[] = [];

      global.fetch = vi.fn().mockImplementation(async (_url: string, init: RequestInit | undefined) => {
        const body = JSON.parse(init.body);

        if (body.texts && Array.isArray(body.texts) && !body.definerApp) {
          translatedTargetLangs.push(body.targetLanguage);
          return {
            ok: true,
            json: async () => ({
              translations: body.texts.map((t: string) => `[${body.targetLanguage}] ${t}`),
            }),
          };
        }

        if (body.prompt?.includes('unique words')) {
          return { ok: true, json: async () => ({ data: { words: ['cat'] } }) };
        }
        if (body.definerApp) {
          return { ok: true, json: async () => ({ definitions: definerItems(body.texts.map(() => ['A small domesticated carnivorous mammal'])) }) };
        }
        if (body.prompt?.includes('evaluate the following definitions')) {
          return {
            ok: true,
            json: async () => ({
              data: {
                results: [{ word: 'cat', filteredDefinitions: ['A small domesticated carnivorous mammal'] }],
              },
            }),
          };
        }
        return { ok: true, json: async () => ({ data: {} }) };
      });

      prismaMock.preset.create.mockResolvedValue({
        id: 30,
        title: 'Preset EN (A1) - 1 words',
        forLanguage: 'en',
        type: 'word-definition',
        body: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      } as Preset);

      await generatePreset({
        images: false,
        language: 'en',
        levels: ['A1'],
        wordsCount: 1,
        translationLanguages: ['ru', 'es'],
      });

      // Target languages translated should be exactly 'ru' and 'es'
      expect(translatedTargetLangs.sort()).toEqual(['es', 'ru']);

      // Check create call
      expect(prismaMock.preset.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          body: [
            {
              word: 'cat',
              definitions: [
                {
                  text: 'A small domesticated carnivorous mammal',
                  translations: {
                    es: '[es] A small domesticated carnivorous mammal',
                    ru: '[ru] A small domesticated carnivorous mammal',
                  },
                  tags: [],
                  levels: [],
                },
              ],
            },
          ],
        }),
      });
    });

    it('should translate definitions into all available languages except source language when translationLanguages is omitted', async () => {
      const translatedTargetLangs: string[] = [];

      global.fetch = vi.fn().mockImplementation(async (_url: string, init: RequestInit | undefined) => {
        const body = JSON.parse(init.body);

        if (body.texts && Array.isArray(body.texts) && !body.definerApp) {
          translatedTargetLangs.push(body.targetLanguage);
          return {
            ok: true,
            json: async () => ({
              translations: body.texts.map((t: string) => `[${body.targetLanguage}] ${t}`),
            }),
          };
        }

        if (body.prompt?.includes('unique words')) {
          return { ok: true, json: async () => ({ data: { words: ['cat'] } }) };
        }
        if (body.definerApp) {
          return { ok: true, json: async () => ({ definitions: definerItems(body.texts.map(() => ['A small domesticated mammal'])) }) };
        }
        if (body.prompt?.includes('evaluate the following definitions')) {
          return {
            ok: true,
            json: async () => ({
              data: {
                results: [{ word: 'cat', filteredDefinitions: ['A small domesticated mammal'] }],
              },
            }),
          };
        }
        return { ok: true, json: async () => ({ data: {} }) };
      });

      prismaMock.preset.create.mockResolvedValue({
        id: 31,
        title: 'Preset EN (A1) - 1 words',
        forLanguage: 'en',
        type: 'word-definition',
        body: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      } as Preset);

      await generatePreset({
        images: false,
        language: 'en',
        levels: ['A1'],
        wordsCount: 1,
      });

      // All SUPPORTED_LANGUAGES except 'en'
      expect(translatedTargetLangs.sort()).toEqual(
        ['de', 'es', 'fr', 'it', 'ja', 'pt', 'ru', 'tr', 'uk', 'zh'].sort()
      );
      expect(translatedTargetLangs).not.toContain('en');
    });
  });

  describe('resolvePresetServices', () => {
    it('uses the env LLM and apps when nothing is overridden, and leaves definer/translator LLM to their services', () => {
      expect(resolvePresetServices(undefined, false, false)).toEqual({
        words: { provider: 'mock', model: 'mock', serviceTier: 'standard', batch: false },
        filter: { provider: 'mock', model: 'mock', serviceTier: 'standard', batch: false },
        dictionary: { provider: 'mock', model: 'mock', serviceTier: 'standard', batch: false },
        definer: { app: 'mock', llm: null, llmMode: 'standard' },
        translator: { app: 'mock', llm: null, llmMode: 'standard' },
      });
    });

    it('prefers a stage-specific LLM over the common one', () => {
      const common = { provider: 'gemini', model: 'gemini-common' } as const;
      const filter = { provider: 'mistral', model: 'mistral-filter' } as const;
      const services = resolvePresetServices({ llm: common, filterLlm: filter, translatorApp: 'llm' }, false, false);

      expect(services.words).toEqual({ ...common, serviceTier: 'standard', batch: false });
      expect(services.filter).toEqual({ ...filter, serviceTier: 'standard', batch: false });
      expect(services.dictionary).toEqual({ ...common, serviceTier: 'standard', batch: false });
      expect(services.definer).toEqual({ app: 'mock', llm: common, llmMode: 'standard' });
      expect(services.translator).toEqual({ app: 'llm', llm: common, llmMode: 'standard' });
    });

    it('uses Flex only for Gemini stages and warns about Mistral ones', () => {
      const services = resolvePresetServices(
        { wordsLlm: { provider: 'gemini', model: 'g' }, filterLlm: { provider: 'mistral', model: 'm' } },
        true,
        false
      );

      expect(services.words.serviceTier).toBe('flex');
      expect(services.definer.llmMode).toBe('flex');
      expect(services.translator.llmMode).toBe('flex');
      expect(services.filter.serviceTier).toBe('standard');
      expect(flexWarnings(services, false, true)).toEqual([
        'Flex inference is not available for Mistral: the filter stage (mistral:m) runs at the standard tier and price.',
      ]);
      expect(flexWarnings(services, false, false)).toEqual([]);
    });

    it('sends every stage through batch jobs in batch mode, without Flex', () => {
      const services = resolvePresetServices({ llm: { provider: 'gemini', model: 'g' } }, true, true);

      expect(services.words).toEqual({ provider: 'gemini', model: 'g', serviceTier: 'standard', batch: true });
      expect(services.filter.batch).toBe(true);
      expect(services.definer.llmMode).toBe('batch');
      expect(services.translator.llmMode).toBe('batch');
    });
  });

  describe('planDictionaryRequests', () => {
    const llm = { provider: 'gemini', model: 'gemini-3.1-flash-lite' } as const;

    it('fits as many words as the output limit allows', () => {
      // 10 definitions × 10 languages ≈ 3,815 tokens a word; 60% of 65,536 = 39,321
      expect(
        planDictionaryRequests({ maxDefinitions: 10, translationLanguagesCount: 10, outputTokenLimit: 65536, llm })
      ).toEqual({ tokensPerWord: 3815, outputTokenLimit: 65536, wordsPerRequest: 10 });
    });

    it('stops when even one word does not fit into a request', () => {
      expect(() =>
        planDictionaryRequests({ maxDefinitions: 50, translationLanguagesCount: 10, outputTokenLimit: 8192, llm })
      ).toThrow(/Lower --definitions-max-count/);
    });
  });

  describe('generatePreset with per-stage services', () => {
    it('sends each stage to the LLM/service it was given', async () => {
      const wordsLlm = { provider: 'gemini', model: 'words-model' } as const;
      const filterLlm = { provider: 'mistral', model: 'filter-model' } as const;
      const definerLlm = { provider: 'gemini', model: 'definer-model' } as const;
      const translatorLlm = { provider: 'mistral', model: 'translator-model' } as const;
      const calls: Record<string, unknown>[] = [];

      global.fetch = vi.fn().mockImplementation(async (_url: string, init: RequestInit) => {
        if (String(_url).includes('/models')) return { ok: true, json: async () => ({ outputTokenLimit: 65536 }) };
        const body = JSON.parse(String(init.body));
        calls.push(body);
        if (body.translatorApp) {
          return { ok: true, json: async () => ({ translations: body.texts.map((t: string) => `[${body.targetLanguage}] ${t}`) }) };
        }
        if (body.definerApp) {
          return { ok: true, json: async () => ({ definitions: definerItems(body.texts.map(() => ['A round edible fruit'])) }) };
        }
        if (body.prompt?.includes('evaluate the following definitions')) {
          return { ok: true, json: async () => ({ data: { results: [{ word: 'apple', filteredDefinitions: ['A round edible fruit'] }] } }) };
        }
        return { ok: true, json: async () => ({ data: { words: ['apple'] } }) };
      });

      prismaMock.preset.create.mockResolvedValue({
        id: 40, title: 't', description: null, forLanguage: 'en', type: 'word-definition', body: [],
        createdAt: new Date(), updatedAt: new Date(),
      } as Preset);

      await generatePreset({
        images: false,
        language: 'en',
        wordsCount: 1,
        translationLanguages: ['ru'],
        services: { wordsLlm, filterLlm, definerApp: 'llm', definerLlm, translatorApp: 'llm', translatorLlm },
      });

      const wordsCall = calls.find((c) => String(c.prompt).includes('Generate a list of'));
      const filterCall = calls.find((c) => String(c.prompt).includes('evaluate the following definitions'));
      const definerCall = calls.find((c) => c.definerApp);
      const translatorCall = calls.find((c) => c.translatorApp);

      expect(wordsCall).toMatchObject({ provider: 'gemini', model: 'words-model' });
      expect(filterCall).toMatchObject({ provider: 'mistral', model: 'filter-model' });
      expect(definerCall).toMatchObject({ definerApp: 'llm', llm: definerLlm });
      expect(translatorCall).toMatchObject({ translatorApp: 'llm', targetLanguage: 'ru', llm: translatorLlm });
    });
  });

  describe('generatePreset in single-request mode', () => {
    it('builds the preset body from one LLM request, without Definer or Translator', async () => {
      const dictionaryLlm = { provider: 'gemini', model: 'dictionary-model' } as const;
      const calls: Record<string, unknown>[] = [];

      global.fetch = vi.fn().mockImplementation(async (_url: string, init: RequestInit) => {
        if (String(_url).includes('/models')) return { ok: true, json: async () => ({ outputTokenLimit: 65536 }) };
        const body = JSON.parse(String(init.body));
        calls.push(body);
        return {
          ok: true,
          json: async () => ({
            data: {
              words: [
                {
                  word: 'Apple',
                  definitions: [
                    { text: 'A round fruit that grows on trees', translations: { ru: 'Круглый фрукт', es: 'Una fruta redonda' } },
                    { text: '***', translations: { ru: '***', es: '***' } },
                    { text: 'A red fruit', translations: { ru: 'Красный фрукт', es: '' } },
                  ],
                },
                { word: 'water', definitions: [] },
                {
                  word: 'bread',
                  definitions: [{ text: 'Food made from flour and baked', translations: { ru: 'Еда из муки', es: 'Comida de harina' } }],
                },
              ],
            },
          }),
        };
      });

      prismaMock.preset.create.mockResolvedValue({
        id: 41, title: 't', description: null, forLanguage: 'en', type: 'word-definition', body: [],
        createdAt: new Date(), updatedAt: new Date(),
      } as Preset);

      await generatePreset({
        images: false,
        language: 'en',
        levels: ['A1'],
        wordsCount: 2,
        translationLanguages: ['ru', 'es'],
        singleRequest: true,
        definitions: { max: 3 },
        services: { dictionaryLlm },
      });

      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({ provider: 'gemini', model: 'dictionary-model' });
      expect(String(calls[0].prompt)).toContain('exactly 2 unique words');
      expect(String(calls[0].prompt)).toContain('ru, es');
      expect(calls[0].jsonSchema).toMatchObject({
        properties: {
          words: {
            items: {
              properties: {
                definitions: { items: { properties: { translations: { required: ['ru', 'es'] } } } },
              },
            },
          },
        },
      });

      expect(prismaMock.preset.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          body: [
            {
              word: 'apple',
              definitions: [
                { text: 'A round fruit that grows on trees', translations: { ru: 'Круглый фрукт', es: 'Una fruta redonda' }, tags: [], levels: [] },
              ],
            },
            {
              word: 'bread',
              definitions: [{ text: 'Food made from flour and baked', translations: { ru: 'Еда из муки', es: 'Comida de harina' }, tags: [], levels: [] }],
            },
          ],
        }),
      });
    });
  });

  describe('generatePreset in single-request mode with presetId', () => {
    it('lists every word of the preset as excluded and appends only new words', async () => {
      const presetWords = Array.from({ length: 150 }, (_, i) => `word${i}`);
      prismaMock.preset.findUnique.mockResolvedValue({
        id: 7, title: 'Big', description: null, forLanguage: 'en', type: 'word-definition',
        body: presetWords.map((word) => ({ word, definitions: [{ text: `def of ${word}`, translations: { ru: 'перевод' }, tags: [], levels: [] }] })),
        createdAt: new Date(), updatedAt: new Date(),
      } as Preset);

      const prompts: string[] = [];
      global.fetch = vi.fn().mockImplementation(async (_url: string, init: RequestInit) => {
        if (String(_url).includes('/models')) return { ok: true, json: async () => ({ outputTokenLimit: 65536 }) };
        const body = JSON.parse(String(init.body));
        prompts.push(body.prompt);
        return {
          ok: true,
          json: async () => ({
            data: {
              words: [
                { word: 'word3', definitions: [{ text: 'Already in the preset', translations: { ru: 'Уже есть' } }] },
                { word: 'lamp', definitions: [{ text: 'A thing that gives light', translations: { ru: 'Даёт свет' } }] },
              ],
            },
          }),
        };
      });
      prismaMock.preset.update.mockResolvedValue({
        id: 7, title: 'Big', description: null, forLanguage: 'en', type: 'word-definition', body: [],
        createdAt: new Date(), updatedAt: new Date(),
      } as Preset);

      await generatePreset({
        images: false,
        language: 'en',
        presetId: 7,
        wordsCount: 1,
        translationLanguages: ['ru'],
        singleRequest: true,
        definitions: { min: 1, max: 2 },
      });

      expect(prompts).toHaveLength(1);
      for (const word of presetWords) {
        expect(prompts[0]).toMatch(new RegExp(`\\b${word}\\b`));
      }
      const savedBody = prismaMock.preset.update.mock.calls[0][0].data.body as Array<{ word: string }>;
      expect(savedBody).toHaveLength(151);
      expect(savedBody.at(-1)).toEqual({
        word: 'lamp',
        definitions: [{ text: 'A thing that gives light', translations: { ru: 'Даёт свет' }, tags: [], levels: [] }],
      });
      expect(savedBody.filter((item) => item.word === 'word3')).toHaveLength(1);
    });
  });

  describe('generatePreset definitions count', () => {
    it('refuses single-request mode without an upper bound on definitions', async () => {
      await expect(generatePreset({ language: 'en', wordsCount: 1, singleRequest: true })).rejects.toThrow(
        /--definitions-count or --definitions-max-count/
      );
    });

    it('sizes the request to fit the output limit and asks for the definitions count', async () => {
      const prompts: string[] = [];
      const schemas: Record<string, unknown>[] = [];
      let next = 0;
      global.fetch = vi.fn().mockImplementation(async (url: string, init: RequestInit) => {
        // A small limit: 60% of 2,000 = 1,200 tokens, one word ≈ 15 + 2 × (30 + 35) = 145 → 8 words a request
        if (String(url).includes('/models')) return { ok: true, json: async () => ({ outputTokenLimit: 2000 }) };
        const body = JSON.parse(String(init.body));
        prompts.push(body.prompt);
        schemas.push(body.jsonSchema);
        const count = Number(/exactly (\d+) /.exec(body.prompt)?.[1]);
        const words = Array.from({ length: count }, () => {
          next++;
          return {
            word: `w${next}`,
            definitions: [
              { text: `First meaning ${next}`, translations: { ru: `Первое ${next}` } },
              { text: `Second meaning ${next}`, translations: { ru: `Второе ${next}` } },
            ],
          };
        });
        return { ok: true, json: async () => ({ data: { words } }) };
      });
      prismaMock.preset.create.mockResolvedValue({
        id: 50, title: 't', description: null, forLanguage: 'en', type: 'word-definition', body: [],
        createdAt: new Date(), updatedAt: new Date(),
      } as Preset);

      await generatePreset({
        images: false,
        language: 'en',
        wordsCount: 8,
        translationLanguages: ['ru'],
        singleRequest: true,
        definitions: { min: 2, max: 2 },
      });

      expect(prompts).toHaveLength(1);
      expect(prompts[0]).toContain('exactly 8 common unique words');
      expect(prompts[0]).toContain('Give exactly 2 definition(s)');
      expect(schemas[0]).toMatchObject({
        additionalProperties: false,
        properties: { words: { items: { properties: { definitions: { maxItems: 2 } } } } },
      });
      const defsSchema = (
        schemas[0] as { properties: { words: { items: { properties: { definitions: Record<string, unknown> } } } } }
      ).properties.words.items.properties.definitions;
      expect(defsSchema.minItems).toBeUndefined();
      const body = prismaMock.preset.create.mock.calls[0][0].data.body as Array<{ definitions: unknown[] }>;
      expect(body).toHaveLength(8);
      expect(body.every((item) => item.definitions.length === 2)).toBe(true);
    });

    it('keeps valid words that return fewer definitions than the prompt minimum instead of dropping them', async () => {
      global.fetch = vi.fn().mockImplementation(async (url: string) => {
        if (String(url).includes('/models')) return { ok: true, json: async () => ({ outputTokenLimit: 65536 }) };
        return {
          ok: true,
          json: async () => ({
            data: {
              words: [
                {
                  word: 'accommodation',
                  definitions: [
                    { text: 'A place where someone can live or stay', translations: { ru: 'Место проживания' } },
                    { text: 'A convenient arrangement or settlement', translations: { ru: 'Удобная договорённость' } },
                  ],
                },
              ],
            },
          }),
        };
      });
      prismaMock.preset.create.mockResolvedValue({
        id: 51, title: 't', description: null, forLanguage: 'en', type: 'word-definition', body: [],
        createdAt: new Date(), updatedAt: new Date(),
      } as Preset);

      await generatePreset({
        images: false,
        language: 'en',
        wordsCount: 1,
        translationLanguages: ['ru'],
        singleRequest: true,
        definitions: { min: 5, max: 20 },
      });

      const body = prismaMock.preset.create.mock.calls[0][0].data.body as Array<{ word: string; definitions: unknown[] }>;
      expect(body).toHaveLength(1);
      expect(body[0].word).toBe('accommodation');
      expect(body[0].definitions).toHaveLength(2);
    });
  });

  describe('generatePreset with --batch', () => {
    const presetRow = {
      id: 60, title: 't', description: null, forLanguage: 'en', type: 'word-definition', body: [],
      createdAt: new Date(), updatedAt: new Date(),
    } as Preset;

    it('stops when the dictionary does not fit into one response and batch is off', async () => {
      global.fetch = vi.fn().mockImplementation(async () => ({ ok: true, json: async () => ({ outputTokenLimit: 2000 }) }));

      await expect(
        generatePreset({ language: 'en', wordsCount: 20, translationLanguages: ['ru'], singleRequest: true, definitions: { max: 2 } })
      ).rejects.toThrow(/Run with --batch to send 3 requests as one batch job/);
    });

    it('runs the pipeline through batch jobs, with the Definer and Translator in batch mode', async () => {
      const batchBodies: Array<{ requests: Array<{ prompt: string }> }> = [];
      const serviceCalls: Record<string, unknown>[] = [];
      global.fetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
        const u = String(url);
        if (u.endsWith('/batches') && init?.method === 'POST') {
          batchBodies.push(JSON.parse(String(init.body)));
          return { ok: true, json: async () => ({ id: `job-${batchBodies.length}` }) };
        }
        const job = /\/batches\/job-(\d+)\?/.exec(u);
        if (job) {
          const results = batchBodies[Number(job[1]) - 1].requests.map((request) =>
            request.prompt.includes('evaluate the following definitions')
              ? { data: { results: [{ word: 'apple', filteredDefinitions: ['A round edible fruit'] }] } }
              : { data: { words: ['apple'] } }
          );
          return { ok: true, json: async () => ({ state: 'succeeded', results }) };
        }
        const body = JSON.parse(String(init?.body));
        serviceCalls.push(body);
        if (body.translatorApp) {
          return { ok: true, json: async () => ({ translations: body.texts.map((t: string) => `[${body.targetLanguage}] ${t}`) }) };
        }
        if (body.definerApp) {
          return { ok: true, json: async () => ({ definitions: definerItems(body.texts.map(() => ['A round edible fruit'])) }) };
        }
        throw new Error(`unexpected fetch ${u}`);
      });
      prismaMock.preset.create.mockResolvedValue(presetRow);

      await generatePreset({ language: 'en', wordsCount: 1, translationLanguages: ['ru', 'es'], batch: true, flex: true });

      // The words request, then the filter request: each a batch job, never a direct generate call
      expect(batchBodies.map((b) => b.requests.length)).toEqual([1, 1]);
      expect(batchBodies[0].requests[0].prompt).toContain('Generate a list of');
      expect(batchBodies[1].requests[0].prompt).toContain('evaluate the following definitions');
      expect(vi.mocked(global.fetch).mock.calls.some(([u]) => String(u).includes('/generate'))).toBe(false);
      expect(serviceCalls.find((c) => c.definerApp)).toMatchObject({ llmMode: 'batch' });
      const translatorCalls = serviceCalls.filter((c) => c.translatorApp);
      expect(translatorCalls.map((c) => c.targetLanguage).sort()).toEqual(['es', 'ru']);
      expect(translatorCalls.every((c) => c.llmMode === 'batch')).toBe(true);
    });

    it('sends all requests of a round as one batch job and builds the preset from its results', async () => {
      const batchBodies: Array<{ provider: string; model: string; requests: Array<{ prompt: string }> }> = [];
      let next = 0;
      let statusChecks = 0;
      global.fetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
        const u = String(url);
        if (u.includes('/models')) return { ok: true, json: async () => ({ outputTokenLimit: 2000 }) };
        if (u.endsWith('/batches') && init?.method === 'POST') {
          batchBodies.push(JSON.parse(String(init.body)));
          return { ok: true, json: async () => ({ id: 'batches/1|m' }) };
        }
        if (u.includes('/batches/batches%2F1%7Cm?provider=mistral')) {
          statusChecks++;
          if (statusChecks === 1) {
            // A provider hiccup while the job keeps running must not abort the command
            return { ok: false, status: 500, text: async () => 'Authentication service unreachable' };
          }
          const results = batchBodies[0].requests.map((request) => {
            const count = Number(/exactly (\d+) /.exec(request.prompt)?.[1]);
            const words = Array.from({ length: count }, () => {
              next++;
              return {
                word: `w${next}`,
                definitions: [
                  { text: `Meaning ${next}`, translations: { ru: `Значение ${next}` } },
                  { text: `Other ${next}`, translations: { ru: `Другое ${next}` } },
                ],
              };
            });
            return { data: { words } };
          });
          return { ok: true, json: async () => ({ state: 'succeeded', results }) };
        }
        throw new Error(`unexpected fetch ${u}`);
      });
      prismaMock.preset.create.mockResolvedValue(presetRow);

      await generatePreset({
        images: false,
        language: 'en',
        wordsCount: 20,
        translationLanguages: ['ru'],
        singleRequest: true,
        batch: true,
        definitions: { max: 2 },
        services: { dictionaryLlm: { provider: 'mistral', model: 'm' } },
      });

      // 8 + 8 + 4 words in one batch job
      expect(batchBodies).toHaveLength(1);
      expect(statusChecks).toBe(2);
      expect(batchBodies[0]).toMatchObject({ provider: 'mistral', model: 'm' });
      expect(batchBodies[0].requests.map((r) => /exactly (\d+) /.exec(r.prompt)?.[1])).toEqual(['8', '8', '4']);
      const body = prismaMock.preset.create.mock.calls[0][0].data.body as unknown[];
      expect(body).toHaveLength(20);
    });
  });

  describe('definitions count in the pipeline filter', () => {
    const filterCall = async (definitions: { min?: number; max?: number }) => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ data: { results: [{ word: 'dog', filteredDefinitions: ['A pet that barks'] }] } }),
      } as Response);
      await filterDefinitionsBatchWithLLM({
        llm: TEST_LLM,
        language: 'en',
        items: [{ word: 'dog', definitions: [{ text: 'A pet that barks', translations: {} }] }],
        definitions,
      });
      return JSON.parse((vi.mocked(global.fetch).mock.calls[0][1] as RequestInit).body as string);
    };

    it('asks for an exact count in the prompt and caps maxItems in the schema (leaving minItems out of schema)', async () => {
      const body = await filterCall({ min: 10, max: 10 });

      expect(body.prompt).toContain('Every word MUST get exactly 10 definition(s)');
      expect(body.prompt).toContain('write additional definitions yourself');
      expect(body.prompt).not.toContain('empty array');
      expect(body.jsonSchema.additionalProperties).toBe(false);
      expect(body.jsonSchema.properties.results.items.properties.filteredDefinitions).toMatchObject({
        maxItems: 10,
      });
      expect(body.jsonSchema.properties.results.items.properties.filteredDefinitions.minItems).toBeUndefined();
    });

    it('passes min and max to the prompt and only maxItems to the schema', async () => {
      const body = await filterCall({ min: 2, max: 5 });

      expect(body.prompt).toContain('between 2 and 5 definition(s)');
      expect(body.jsonSchema.properties.results.items.properties.filteredDefinitions).toMatchObject({
        maxItems: 5,
      });
      expect(body.jsonSchema.properties.results.items.properties.filteredDefinitions.minItems).toBeUndefined();
    });
  });
});
