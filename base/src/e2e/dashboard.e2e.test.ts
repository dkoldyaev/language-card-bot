import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import app from '../app';
import { prisma } from '../prisma';
import type { TMessage } from '../types/message';
import {
  clearDatabase,
  setupMercureListener,
  setupTestUser,
  stubDefinerAndTranslator,
  type TestSetup,
  teardownMercureListener,
  waitForMercureMessages,
} from './helpers';

/**
 * The dashboard's numbers are cached. Every test reads them first (as the open dashboard does),
 * then changes something and expects the next read to show the change, not the cached copy.
 */
describe('Dashboard E2E', () => {
  const testUsername = 'dashboard_user';
  let setup: TestSetup;
  let reader: ReadableStreamDefaultReader<Uint8Array>;
  let messages: TMessage[] = [];
  let streamPromise: Promise<void>;
  let stub: { restore: () => void };

  const post = (path: string, body: object) => request(app).post(`/api/v1/${path}`).set('Authorization', `Bearer ${setup.token}`).send(body);
  async function stats() {
    const res = await request(app)
      .get(`/api/v1/dashboard/stats?dictionaryId=${setup.dictionary.id}`)
      .set('Authorization', `Bearer ${setup.token}`);
    expect(res.status).toBe(200);
    return res.body.stats;
  }
  const answer = (suggestion: string) => post('quiz/answer', { dictionaryId: setup.dictionary.id, suggestion });

  beforeEach(async () => {
    await clearDatabase();
    stub = stubDefinerAndTranslator();
    setup = await setupTestUser(testUsername);

    const sse = await setupMercureListener(testUsername);
    reader = sse.reader;
    messages = sse.messages;
    streamPromise = sse.streamPromise;
  });

  afterEach(async () => {
    stub.restore();
    await teardownMercureListener(reader, streamPromise);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('a new dictionary starts with nothing learnt', async () => {
    expect(await stats()).toMatchObject({
      streak: 0,
      todayCount: 0,
      totalWords: 0,
      totalDefinitions: 0,
      totalAttempts: 0,
      accuracy: 0,
      mastery: { newWords: 0, learningWords: 0, masteredWords: 0 },
      needsAttention: [],
    });
  });

  it('counts the definitions that arrive after the words were added', async () => {
    await post('add_word/batch', { words: ['apple', 'pear'], dictionaryId: setup.dictionary.id });
    // The dashboard reloads its numbers right after the words are accepted, before any definition.
    expect(await stats()).toMatchObject({ totalWords: 2, mastery: { newWords: 2 } });

    await waitForMercureMessages(messages, (m) => m.type === 'definition_translate_loaded', 2);

    expect(await stats()).toMatchObject({ totalWords: 2, totalDefinitions: 4 });
  });

  it('every answer moves the numbers: accuracy, today, streak, mastery and the words needing attention', async () => {
    const word = await prisma.word.create({
      data: {
        dictionaryId: setup.dictionary.id,
        text: 'apple',
        definitions: { create: { text: 'a round fruit', translation: { create: { text: 'яблоко' } } } },
      },
    });
    expect((await post('quiz/start', { dictionaryId: setup.dictionary.id })).status).toBe(200);
    expect(await stats()).toMatchObject({ totalAttempts: 0, mastery: { newWords: 1 } });

    await answer('banana');

    expect(await stats()).toMatchObject({
      totalAttempts: 1,
      todayCount: 1,
      streak: 1,
      accuracy: 0,
      mastery: { newWords: 0, learningWords: 1, masteredWords: 0 },
      needsAttention: [{ wordId: word.id, text: 'apple', definition: 'a round fruit', translation: 'яблоко', errorCount: 1, successCount: 0, lastResult: 'INCORRECT' }],
    });

    for (let i = 0; i < 3; i++) await answer('apple');

    expect(await stats()).toMatchObject({
      totalAttempts: 4,
      todayCount: 4,
      accuracy: 75,
      mastery: { newWords: 0, learningWords: 0, masteredWords: 1 },
    });
  });

  it('a corrected definition is what the words needing attention show', async () => {
    const word = await prisma.word.create({
      data: { dictionaryId: setup.dictionary.id, text: 'apple', definitions: { create: { text: 'a fruti' } } },
      include: { definitions: true },
    });
    await post('quiz/start', { dictionaryId: setup.dictionary.id });
    await answer('banana');
    expect((await stats()).needsAttention).toMatchObject([{ text: 'apple', definition: 'a fruti' }]);

    const edit = await request(app)
      .put(`/api/v1/definition_edit/${word.definitions[0].id}`)
      .set('Authorization', `Bearer ${setup.token}`)
      .send({ text: 'a fruit' });
    expect(edit.status).toBe(200);

    expect((await stats()).needsAttention).toMatchObject([{ text: 'apple', definition: 'a fruit' }]);
  });

  it('deleted words leave the numbers', async () => {
    const words = await Promise.all(
      ['apple', 'pear'].map((text) =>
        prisma.word.create({ data: { dictionaryId: setup.dictionary.id, text, definitions: { create: { text: `a ${text}` } } } }),
      ),
    );
    expect(await stats()).toMatchObject({ totalWords: 2, totalDefinitions: 2 });

    await request(app).delete(`/api/v1/word_delete/${words[0].id}`).set('Authorization', `Bearer ${setup.token}`);

    expect(await stats()).toMatchObject({ totalWords: 1, totalDefinitions: 1 });
  });
});
