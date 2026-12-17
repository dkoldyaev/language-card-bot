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
  stubDefinitions,
  stubTranslation,
  type TestSetup,
  teardownMercureListener,
  waitForMercureMessages,
} from './helpers';

describe('Words E2E', () => {
  const testUsername = 'words_user';
  let setup: TestSetup;
  let reader: ReadableStreamDefaultReader<Uint8Array>;
  let messages: TMessage[] = [];
  let streamPromise: Promise<void>;
  let stub: { restore: () => void };

  const addWords = (words: string[]) =>
    request(app)
      .post('/api/v1/add_word/batch')
      .set('Authorization', `Bearer ${setup.token}`)
      .send({ words, dictionaryId: setup.dictionary.id });

  const storedWords = () =>
    prisma.word.findMany({
      where: { dictionaryId: setup.dictionary.id },
      include: { definitions: { include: { translation: true }, orderBy: { id: 'asc' } } },
      orderBy: { text: 'asc' },
    });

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

  it('added words get definitions in the language learnt and translations into the native one, live', async () => {
    const res = await addWords(['Apple ', 'pear']);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ addedCount: 2, duplicateCount: 0 });

    // The open page hears each stage: the words, their definitions, then the translations.
    const [processing] = await waitForMercureMessages(messages, (m) => m.type === 'dictionary_add_processing', 1);
    expect(processing).toMatchObject({ words: expect.arrayContaining([expect.objectContaining({ word: 'apple' }), expect.objectContaining({ word: 'pear' })]) });

    const received = await waitForMercureMessages(messages, (m) => m.type === 'dictionary_add_definitions_received', 2);
    for (const word of ['apple', 'pear']) {
      const event = received.find((m) => m.type === 'dictionary_add_definitions_received' && m.words[0].word === word);
      expect(event, `definitions event for ${word}`).toBeDefined();
      expect(event?.type === 'dictionary_add_definitions_received' && event.words[0].definitions.map((d) => d.text)).toEqual(stubDefinitions(word, 'en'));
    }

    const translated = await waitForMercureMessages(messages, (m) => m.type === 'definition_translate_loaded', 2);
    const translationsSent = translated.flatMap((m) => (m.type === 'definition_translate_loaded' ? m.words.flatMap((w) => w.definitions.map((d) => d.translation)) : []));
    expect(translationsSent.sort()).toEqual(
      ['apple', 'pear'].flatMap((word) => stubDefinitions(word, 'en').map((text) => stubTranslation(text, 'en', 'ru'))).sort(),
    );

    // And all of it is stored: what a reload shows.
    const words = await storedWords();
    expect(words.map((w) => w.text)).toEqual(['apple', 'pear']);
    for (const word of words) {
      expect(word.definitions.map((d) => [d.text, d.translation?.text])).toEqual(
        stubDefinitions(word.text, 'en').map((text) => [text, stubTranslation(text, 'en', 'ru')]),
      );
    }
  });

  it('a word already in the dictionary, or twice in one list, is reported and not added again', async () => {
    expect((await addWords(['apple'])).body).toMatchObject({ addedCount: 1, duplicateCount: 0 });

    const res = await addWords(['APPLE', ' apple', 'kiwi', 'kiwi']);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ addedCount: 1, duplicateCount: 3 });
    const [duplicates] = await waitForMercureMessages(messages, (m) => m.type === 'dictionary_add_duplicate', 1);
    expect(duplicates.type === 'dictionary_add_duplicate' && [...new Set(duplicates.words)].sort()).toEqual(['apple', 'kiwi']);
    expect((await storedWords()).map((w) => w.text)).toEqual(['apple', 'kiwi']);
  });

  it('refuses a list with no real words', async () => {
    const res = await addWords(['  ', '']);

    expect(res.status).toBe(400);
    expect(await storedWords()).toEqual([]);
  });

  it('deleting a word removes it with its definitions; a bulk delete removes exactly the chosen words', async () => {
    await addWords(['apple', 'pear', 'plum', 'kiwi']);
    await waitForMercureMessages(messages, (m) => m.type === 'dictionary_add_definitions_received', 4);
    const byText = Object.fromEntries((await storedWords()).map((w) => [w.text, w]));

    const single = await request(app).delete(`/api/v1/word_delete/${byText.apple.id}`).set('Authorization', `Bearer ${setup.token}`);
    expect(single.status).toBe(200);

    const bulk = await request(app)
      .post('/api/v1/word_delete/bulk')
      .set('Authorization', `Bearer ${setup.token}`)
      .send({ wordIds: [byText.pear.id, byText.plum.id] });
    expect(bulk.status).toBe(200);

    expect((await storedWords()).map((w) => w.text)).toEqual(['kiwi']);
    const orphanDefinitions = await prisma.definition.count({ where: { wordId: { in: [byText.apple.id, byText.pear.id, byText.plum.id] } } });
    expect(orphanDefinitions).toBe(0);
  });
});
