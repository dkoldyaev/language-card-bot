import { describe, expect, it } from 'vitest';
import { assertMatchesSchema, type JsonSchema } from '../core/ILLMProvider';
import { MockProvider } from './MockProvider';

const str = { type: 'string' };
const strArray = { type: 'array', items: str };
function obj(properties: Record<string, unknown>, extra: Record<string, unknown> = {}): JsonSchema {
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false, ...extra };
}
function arr(items: unknown, extra: Record<string, unknown> = {}): JsonSchema {
  return { type: 'array', items, ...extra };
}

/** Generates with the mock and checks the answer against the schema, as the LLM service route does. */
async function generate(prompt: string, jsonSchema: JsonSchema): Promise<unknown> {
  const result = await new MockProvider(0).generate({ prompt, model: 'test-model', jsonSchema, serviceTier: 'standard' });
  assertMatchesSchema('mock', 'test-model', jsonSchema, result);
  return result;
}

describe('MockProvider', () => {
  it('returns the asked number of words for a word-list schema', async () => {
    const result = (await generate('Generate a list of exactly 3 unique words in en', obj({ words: strArray }))) as {
      words: string[];
    };
    expect(result.words).toEqual(['apple', 'banana', 'orange']);
  });

  it('returns two senses for a definer draft', async () => {
    const schema = obj({ senses: arr(obj({ partOfSpeech: str, meaning: str, example: str })) });
    const result = (await generate('List the senses of the English word "cat".', schema)) as { senses: unknown[] };
    expect(result.senses).toHaveLength(2);
  });

  it('groups definer draft senses with the same number into one meaning', async () => {
    const schema = obj({
      meanings: arr(obj({ members: strArray, partOfSpeech: str, text: str, tags: strArray, levels: strArray })),
    });
    const prompt = 'Senses:\n\nA1 (noun) Mock sense 1 | e.g. x\nA2 (noun) Mock sense 2 | e.g. y\nB1 (noun) Mock sense 1 | e.g. z';
    const result = (await generate(prompt, schema)) as { meanings: Array<{ members: string[] }> };
    expect(result.meanings.map((m) => m.members)).toEqual([['A1', 'B1'], ['A2']]);
  });

  it('returns levels of every listed definition for the FreeDictionary levels schema', async () => {
    const schema = obj({
      words: arr(
        obj({
          wordIndex: { type: 'integer' },
          definitionsByIndex: arr(obj({ definitionIndex: { type: 'integer' }, tags: strArray, levels: strArray })),
        })
      ),
    });
    const prompt = 'Intro\n\nWord [1] "cat":\n  1. [noun] a pet\n  2. [verb] to vomit\n\nWord [2] "dog":\n  1. [noun] a pet\n\nOutro';
    const result = (await generate(prompt, schema)) as {
      words: Array<{ wordIndex: number; definitionsByIndex: Array<{ definitionIndex: number }> }>;
    };
    expect(result.words.map((w) => [w.wordIndex, w.definitionsByIndex.map((d) => d.definitionIndex)])).toEqual([
      [1, [1, 2]],
      [2, [1]],
    ]);
  });

  it('masks the target word in filtered definitions and rewrites all-mask ones', async () => {
    const schema = obj({ results: arr(obj({ word: str, filteredDefinitions: strArray })) });
    const items = [{ word: 'dog', definitions: ['hot dog is delicious', 'A dog barking', 'dog'] }];
    const prompt = `evaluate the following definitions for the words:\n${JSON.stringify(items, null, 2)}\n\nTasks:\n...`;
    const result = (await generate(prompt, schema)) as { results: Array<{ word: string; filteredDefinitions: string[] }> };
    expect(result.results).toEqual([
      {
        word: 'dog',
        filteredDefinitions: ['hot *** is delicious', 'A *** barking', 'A mock learner definition explaining *** (test-model)'],
      },
    ]);
  });

  it('translates every listed text for the translator schema', async () => {
    const result = await generate('Translate...\n\nTexts:\n["one", "two"]', obj({ translations: strArray }));
    expect(result).toEqual({ translations: ['[Mock LLM: test-model] one', '[Mock LLM: test-model] two'] });
  });

  it('returns English keyword sets with the target word first', async () => {
    const prompt = 'Extract keywords for the target word "plane" based on its definition:\n"a flying vehicle with wings"';
    const result = await generate(prompt, obj({ keywordSets: arr(strArray) }));
    expect(result).toEqual({ keywordSets: [['plane'], ['flying'], ['vehicle'], ['with']] });
  });

  it('answers an unknown schema with a value built from the schema', async () => {
    const schema = obj({ title: str, count: { type: 'number' }, level: { type: 'string', enum: ['A1', 'A2'] }, tags: strArray });
    expect(await generate('anything', schema)).toEqual({ title: 'mock', count: 1, level: 'A1', tags: ['mock'] });
  });

  it('generates full dictionary entries for the single-request schema', async () => {
    const schema = obj({
      words: arr(
        obj({
          word: str,
          definitions: arr(obj({ text: str, translations: obj({ ru: str, de: str }) }), { maxItems: 3 }),
        })
      ),
    });
    const prompt =
      'Build a learner\'s dictionary of exactly 3 unique words in language "en" strictly for CEFR proficiency level "A2". Do not include any of the following words: apple.\n2. Give exactly 3 definition(s)';
    const result = (await generate(prompt, schema)) as {
      words: Array<{ word: string; definitions: Array<{ text: string; translations: Record<string, string> }> }>;
    };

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
