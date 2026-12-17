import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import app from '../app';
import { prisma } from '../prisma';
import type { TMessage } from '../types/message';
import { clearDatabase, setupMercureListener, setupTestUser, type TestSetup, teardownMercureListener, waitForMercureMessage } from './helpers';

/** A tab that opens later (or reloads) asks for the state and gets the quiz exactly as it was left. */
describe('State Sync E2E', () => {
  const testUsername = 'state_sync_user';
  let setup: TestSetup;
  let reader: ReadableStreamDefaultReader<Uint8Array>;
  let messages: TMessage[] = [];
  let streamPromise: Promise<void>;

  const post = (path: string, body: object = {}) =>
    request(app).post(`/api/v1/${path}`).set('Authorization', `Bearer ${setup.token}`).send(body);

  beforeEach(async () => {
    await clearDatabase();
    setup = await setupTestUser(testUsername);

    const sse = await setupMercureListener(testUsername);
    reader = sse.reader;
    messages = sse.messages;
    streamPromise = sse.streamPromise;
  });

  afterEach(async () => {
    await teardownMercureListener(reader, streamPromise);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('restores the card on screen, with the variants and translation the learner opened', async () => {
    const word = await prisma.word.create({
      data: {
        dictionaryId: setup.dictionary.id,
        text: 'apple',
        definitions: { create: { text: 'a round fruit', translation: { create: { text: 'круглый фрукт' } } } },
      },
      include: { definitions: true },
    });
    const dictionaryId = setup.dictionary.id;
    expect((await post('quiz/start', { dictionaryId })).status).toBe(200);
    expect((await post('quiz/variants', { dictionaryId })).status).toBe(200);
    expect((await post('quiz/translate_definition', { dictionaryId })).status).toBe(200);

    const res = await post('state/sync');

    expect(res.status).toBe(200);
    const expected = {
      type: 'state_sync',
      activeDictionaryId: dictionaryId,
      activeDictionary: { id: dictionaryId, name: 'EN (RU)', targetLanguage: 'en', baseLanguage: 'ru' },
      showVariants: true,
      showDefinitionTranslation: true,
      currentWordId: word.id,
      currentWord: { id: word.id, text: 'apple' },
      currentDefinitionId: word.definitions[0].id,
      currentDefinition: { id: word.definitions[0].id, text: 'a round fruit', translation: 'круглый фрукт' },
    };
    expect(res.body.state).toMatchObject(expected);
    expect(await waitForMercureMessage(messages, (m) => m.type === 'state_sync')).toMatchObject(expected);
  });

  it('a learner who has not started a quiz gets the dictionary and no card', async () => {
    const res = await post('state/sync');

    expect(res.body.state).toMatchObject({
      activeDictionaryId: setup.dictionary.id,
      currentWordId: null,
      currentDefinitionId: null,
      showVariants: false,
      showDefinitionTranslation: false,
    });
    expect(res.body.state.currentWord).toBeUndefined();
    expect(res.body.state.currentDefinition).toBeUndefined();
  });

  it('a card whose word was deleted is not restored', async () => {
    const word = await prisma.word.create({
      data: { dictionaryId: setup.dictionary.id, text: 'apple', definitions: { create: { text: 'a round fruit' } } },
    });
    expect((await post('quiz/start', { dictionaryId: setup.dictionary.id })).status).toBe(200);
    await request(app).delete(`/api/v1/word_delete/${word.id}`).set('Authorization', `Bearer ${setup.token}`);

    const res = await post('state/sync');

    expect(res.status).toBe(200);
    expect(res.body.state).toMatchObject({ currentWordId: null, currentDefinitionId: null });
    expect(res.body.state.currentWord).toBeUndefined();
    expect(res.body.state.currentDefinition).toBeUndefined();
  });
});
