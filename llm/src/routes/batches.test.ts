import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import app from '../index';
import { resetMockBatches } from '../providers/MockProvider';

const WORDS_SCHEMA = {
  type: 'object',
  properties: { words: { type: 'array', items: { type: 'string' } } },
  required: ['words'],
  additionalProperties: false,
};

describe('/api/v1/batches (MockProvider async emulation)', () => {
  beforeEach(() => {
    resetMockBatches();
  });

  it('emulates async batch lifecycle: running on initial poll, then succeeded with results in request order', async () => {
    const created = await request(app)
      .post('/api/v1/batches')
      .send({
        provider: 'mock',
        model: 'mock',
        requests: [
          { prompt: 'Generate a list of exactly 2 unique words', jsonSchema: WORDS_SCHEMA },
          { prompt: 'Generate a list of exactly 3 common unique words', jsonSchema: WORDS_SCHEMA },
        ],
      });
    expect(created.status).toBe(201);
    expect(created.body.id).toBe('mock-batch-1');

    // First status check emulates an in-progress batch job at the provider
    const firstPoll = await request(app).get(`/api/v1/batches/${created.body.id}`).query({ provider: 'mock' });
    expect(firstPoll.status).toBe(200);
    expect(firstPoll.body).toEqual({ state: 'running' });

    // Second status check transitions to succeeded and returns distinct words across sub-requests in request order
    const secondPoll = await request(app).get(`/api/v1/batches/${created.body.id}`).query({ provider: 'mock' });
    expect(secondPoll.status).toBe(200);
    expect(secondPoll.body.state).toBe('succeeded');
    expect(secondPoll.body.results.map((r: { data: { words: string[] } }) => r.data.words.length)).toEqual([2, 3]);
    const allWords = secondPoll.body.results.flatMap((r: { data: { words: string[] } }) => r.data.words);
    expect(new Set(allWords).size).toBe(5);

    // Subsequent status checks return the cached succeeded results deterministically
    const thirdPoll = await request(app).get(`/api/v1/batches/${created.body.id}`).query({ provider: 'mock' });
    expect(thirdPoll.status).toBe(200);
    expect(thirdPoll.body).toEqual(secondPoll.body);
  });

  it('generates valid single-request dictionary entries with masked definitions and target translations', async () => {
    const dictionarySchema = {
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
                maxItems: 2,
                items: {
                  type: 'object',
                  properties: {
                    text: { type: 'string' },
                    translations: {
                      type: 'object',
                      properties: { ru: { type: 'string' }, es: { type: 'string' } },
                      required: ['ru', 'es'],
                      additionalProperties: false,
                    },
                  },
                  required: ['text', 'translations'],
                  additionalProperties: false,
                },
              },
            },
            required: ['word', 'definitions'],
            additionalProperties: false,
          },
        },
      },
      required: ['words'],
      additionalProperties: false,
    };

    const created = await request(app)
      .post('/api/v1/batches')
      .send({
        provider: 'mock',
        model: 'mock',
        requests: [
          {
            prompt:
              'Build a learner\'s dictionary of exactly 4 common unique words in language "en". Do not include any of the following words: apple, banana.\n2. Give exactly 2 definition(s)',
            jsonSchema: dictionarySchema,
          },
        ],
      });
    expect(created.status).toBe(201);

    const runningPoll = await request(app).get(`/api/v1/batches/${created.body.id}`).query({ provider: 'mock' });
    expect(runningPoll.body.state).toBe('running');

    const finalPoll = await request(app).get(`/api/v1/batches/${created.body.id}`).query({ provider: 'mock' });
    expect(finalPoll.body.state).toBe('succeeded');

    const words = finalPoll.body.results[0].data.words as Array<{
      word: string;
      definitions: Array<{ text: string; translations: Record<string, string> }>;
    }>;
    expect(words).toHaveLength(4);
    expect(words.map((w) => w.word)).not.toContain('apple');
    expect(words.map((w) => w.word)).not.toContain('banana');
    for (const entry of words) {
      expect(entry.definitions).toHaveLength(2);
      for (const def of entry.definitions) {
        expect(def.text).toContain('***');
        expect(def.translations.ru).toBeTruthy();
        expect(def.translations.es).toBeTruthy();
      }
    }
  });

  it('reports failed status for an unknown batch id', async () => {
    const res = await request(app).get('/api/v1/batches/unknown-id').query({ provider: 'mock' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ state: 'failed', error: 'Unknown mock batch unknown-id' });
  });

  it('rejects a request with a non-strict schema', async () => {
    const res = await request(app)
      .post('/api/v1/batches')
      .send({ provider: 'mock', model: 'mock', requests: [{ prompt: 'p', jsonSchema: { type: 'object', properties: {} } }] });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('INVALID_REQUEST');
  });

  it('rejects an empty batch', async () => {
    const res = await request(app).post('/api/v1/batches').send({ provider: 'mock', model: 'mock', requests: [] });
    expect(res.status).toBe(400);
  });
});
