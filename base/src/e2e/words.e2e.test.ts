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
  waitForMercureMessage,
  waitForMercureMessages,
} from './helpers';

/** Three tries with a 1 s, then 2 s pause: a word gives up on the definer after about 3 s. */
const GIVE_UP_TIMEOUT_MS = 15_000;

describe('Words E2E', () => {
  const testUsername = 'words_user';
  let setup: TestSetup;
  let reader: ReadableStreamDefaultReader<Uint8Array>;
  let messages: TMessage[] = [];
  let streamPromise: Promise<void>;
  let stub: ReturnType<typeof stubDefinerAndTranslator>;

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

  const retry = (wordIds: number[]) =>
    request(app).post('/api/v1/add_word/retry').set('Authorization', `Bearer ${setup.token}`).send({ wordIds });

  const failedEvent = (word: string) => (m: TMessage) =>
    m.type === 'dictionary_add_definitions_failed' && m.words.some((w) => w.word === word);

  it('a word the definer knows no meaning for is marked as such and the page is told, instead of waiting forever', async () => {
    stub.unknownWords.add('qwzx');

    await addWords(['qwzx', 'apple']);

    const event = await waitForMercureMessage(messages, failedEvent('qwzx'));
    expect(event.type === 'dictionary_add_definitions_failed' && event.words).toEqual([
      { wordId: expect.any(Number), word: 'qwzx', status: 'NOT_FOUND' },
    ]);
    await waitForMercureMessage(messages, (m) => m.type === 'dictionary_add_definitions_received' && m.words[0].word === 'apple');

    const words = await storedWords();
    expect(words.map((w) => [w.text, w.definitionsStatus, w.definitions.length])).toEqual([
      ['apple', 'READY', 2],
      ['qwzx', 'NOT_FOUND', 0],
    ]);
    // An unknown word is an answer, not an error: the definer is not asked again on its own.
    expect(stub.definerCalls.filter((w) => w === 'qwzx')).toEqual(['qwzx']);
  });

  it('a word whose definer keeps failing is tried three times, then marked failed and the page is told', async () => {
    stub.brokenWords.add('apple');

    await addWords(['apple']);

    const event = await waitForMercureMessage(messages, failedEvent('apple'), 0, GIVE_UP_TIMEOUT_MS);
    expect(event.type === 'dictionary_add_definitions_failed' && event.words).toEqual([
      { wordId: expect.any(Number), word: 'apple', status: 'FAILED' },
    ]);
    expect(stub.definerCalls).toEqual(['apple', 'apple', 'apple']);
    const [word] = await storedWords();
    expect([word.definitionsStatus, word.definitions]).toEqual(['FAILED', []]);
  }, GIVE_UP_TIMEOUT_MS + 5_000);

  it('a definer that recovers before the last try saves the definitions as usual', async () => {
    stub.brokenWords.add('apple');

    await addWords(['apple']);
    // The first try fails; let the next one through.
    while (stub.definerCalls.length < 1) await new Promise((resolve) => setTimeout(resolve, 25));
    stub.brokenWords.delete('apple');

    await waitForMercureMessage(messages, (m) => m.type === 'dictionary_add_definitions_received', 0, GIVE_UP_TIMEOUT_MS);
    const [word] = await storedWords();
    expect([word.definitionsStatus, word.definitions.map((d) => d.text)]).toEqual(['READY', stubDefinitions('apple', 'en')]);
    expect(messages.some((m) => m.type === 'dictionary_add_definitions_failed')).toBe(false);
  }, GIVE_UP_TIMEOUT_MS + 5_000);

  it('asking again gets the definitions of words that had none and leaves ready words alone', async () => {
    stub.unknownWords.add('qwzx');
    stub.unknownWords.add('plumm');
    await addWords(['qwzx', 'plumm', 'apple']);
    await waitForMercureMessages(messages, (m) => m.type === 'dictionary_add_definitions_failed', 2);
    await waitForMercureMessage(messages, (m) => m.type === 'dictionary_add_definitions_received');
    const byText = Object.fromEntries((await storedWords()).map((w) => [w.text, w]));

    // The definer has learnt one of the two words since.
    stub.unknownWords.delete('qwzx');
    const since = messages.length;
    const res = await retry([byText.qwzx.id, byText.plumm.id, byText.apple.id]);

    expect(res.status).toBe(200);
    expect(res.body.retriedCount).toBe(2);
    const processing = await waitForMercureMessage(messages, (m) => m.type === 'dictionary_add_processing', since);
    expect(processing.type === 'dictionary_add_processing' && processing.words.map((w) => w.word).sort()).toEqual(['plumm', 'qwzx']);
    await waitForMercureMessage(messages, (m) => m.type === 'dictionary_add_definitions_received' && m.words[0].word === 'qwzx', since);
    await waitForMercureMessage(messages, failedEvent('plumm'), since);

    const words = await storedWords();
    expect(words.map((w) => [w.text, w.definitionsStatus, w.definitions.map((d) => d.text)])).toEqual([
      ['apple', 'READY', stubDefinitions('apple', 'en')],
      ['plumm', 'NOT_FOUND', []],
      ['qwzx', 'READY', stubDefinitions('qwzx', 'en')],
    ]);
    // The ready word was not sent to the definer again.
    expect(stub.definerCalls.filter((w) => w === 'apple')).toEqual(['apple']);
  });

  it('asking again for an unknown word is refused and changes nothing', async () => {
    stub.unknownWords.add('qwzx');
    await addWords(['qwzx']);
    await waitForMercureMessage(messages, failedEvent('qwzx'));
    const [word] = await storedWords();

    const res = await retry([word.id, word.id + 1000]);

    expect(res.status).toBe(404);
    expect((await storedWords())[0].definitionsStatus).toBe('NOT_FOUND');
    expect(stub.definerCalls).toEqual(['qwzx']);
  });
});
