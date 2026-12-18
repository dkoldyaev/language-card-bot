import { UserFeature } from '@prisma/client';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import app from '../app';
import { setUserFeature } from '../features/user_features/user_features.service';
import { prisma } from '../prisma';
import type { TMessage } from '../types/message';
import { clearDatabase, setupMercureListener, setupTestUser, type TestSetup, teardownMercureListener } from './helpers';

/**
 * Every endpoint that takes a dictionary, word or definition id must refuse ids that belong to
 * someone else, and leave the owner's data and event stream untouched.
 */
describe('Ownership E2E', () => {
  let owner: TestSetup;
  let intruderToken: string;
  let intruderWordId: number;
  let wordId: number;
  let definitionId: number;
  let imageId: number;
  let presetId: number;
  let ownerMessages: TMessage[];
  let reader: ReadableStreamDefaultReader<Uint8Array>;
  let streamPromise: Promise<void>;

  beforeAll(async () => {
    await clearDatabase();
  });

  beforeEach(async () => {
    await clearDatabase();
    owner = await setupTestUser('owner_user');
    const intruder = await setupTestUser('intruder_user');
    intruderToken = intruder.token;
    intruderWordId = (await prisma.word.create({ data: { dictionaryId: intruder.dictionary.id, text: 'kiwi' } })).id;
    // With card images on, the intruder gets past the feature check and reaches the ownership one.
    await setUserFeature(intruder.user.id, UserFeature.CARD_IMAGES, true);

    const word = await prisma.word.create({
      data: {
        dictionaryId: owner.dictionary.id,
        text: 'apple',
        definitions: {
          create: {
            text: 'a round fruit',
            translation: { create: { text: 'яблоко' } },
            images: { create: { url: 'https://images.test/apple.png', source: 'test', text: 'apple', hosted: false, authorName: 'Jane', authorUrl: null, pageUrl: 'https://images.test/apple', providerName: 'Test', providerUrl: 'https://images.test/', license: null } },
          },
        },
      },
      include: { definitions: { include: { images: true } } },
    });
    wordId = word.id;
    definitionId = word.definitions[0].id;
    imageId = word.definitions[0].images[0].id;
    presetId = (
      await prisma.preset.create({
        data: { title: 'Fruits', forLanguage: 'en', type: 'word-definition', body: [{ word: 'pear', definitions: [{ text: 'a fruit', translations: {}, tags: [], levels: [] }] }] },
      })
    ).id;

    const sse = await setupMercureListener('owner_user');
    ownerMessages = sse.messages;
    reader = sse.reader;
    streamPromise = sse.streamPromise;
  });

  afterEach(async () => {
    await teardownMercureListener(reader, streamPromise);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const attempts: Array<[string, () => request.Test]> = [
    ['read the word list', () => request(app).get(`/api/v1/dictionary?dictionaryId=${owner.dictionary.id}`)],
    ['read the dictionary', () => request(app).get(`/api/v1/dictionaries/${owner.dictionary.id}`)],
    ['rename the dictionary', () => request(app).patch(`/api/v1/dictionaries/${owner.dictionary.id}`).send({ name: 'Mine now' })],
    ['change its languages', () => request(app).patch(`/api/v1/dictionaries/${owner.dictionary.id}`).send({ targetLanguage: 'es' })],
    ['delete the dictionary', () => request(app).delete(`/api/v1/dictionaries/${owner.dictionary.id}`)],
    ['select the dictionary', () => request(app).post(`/api/v1/dictionaries/${owner.dictionary.id}/select`)],
    ['add a word', () => request(app).post('/api/v1/add_word').send({ word: 'banana', dictionaryId: owner.dictionary.id })],
    ['add words in a batch', () => request(app).post('/api/v1/add_word/batch').send({ words: ['banana'], dictionaryId: owner.dictionary.id })],
    ['apply a preset', () => request(app).post('/api/v1/preset/apply_preset').send({ presetId, dictionaryId: owner.dictionary.id })],
    ['apply a preset by its address', () => request(app).post(`/api/v1/preset/${presetId}/apply`).send({ dictionaryId: owner.dictionary.id })],
    ['ask again for the definitions of a word', () => request(app).post('/api/v1/add_word/retry').send({ wordIds: [wordId] })],
    ['ask again for definitions, hiding a word among their own', () => request(app).post('/api/v1/add_word/retry').send({ wordIds: [intruderWordId, wordId] })],
    ['delete a word', () => request(app).delete(`/api/v1/word_delete/${wordId}`)],
    ['bulk-delete words', () => request(app).post('/api/v1/word_delete/bulk').send({ wordIds: [wordId] })],
    // All or nothing: hiding a foreign id among one's own words must not delete either.
    ['bulk-delete words mixed with their own', () => request(app).post('/api/v1/word_delete/bulk').send({ wordIds: [intruderWordId, wordId] })],
    ['add a definition', () => request(app).post('/api/v1/definition_add').send({ wordId, text: 'stolen' })],
    ['edit a definition', () => request(app).put(`/api/v1/definition_edit/${definitionId}`).send({ text: 'stolen' })],
    ['edit a translation', () => request(app).put(`/api/v1/definition_translate_edit/${definitionId}`).send({ text: 'stolen' })],
    ['delete a definition', () => request(app).delete(`/api/v1/definition_delete/${definitionId}`)],
    ['delete a card image', () => request(app).delete(`/api/v1/image/${definitionId}/${imageId}`)],
    ['start a quiz', () => request(app).post('/api/v1/quiz/start').send({ dictionaryId: owner.dictionary.id })],
    ['draw a quiz card', () => request(app).post('/api/v1/quiz/next_card').send({ dictionaryId: owner.dictionary.id })],
    ['read dashboard stats', () => request(app).get(`/api/v1/dashboard/stats?dictionaryId=${owner.dictionary.id}`)],
  ];

  it.each(attempts)('refuses to let another user %s', async (_action, send) => {
    const res = await send().set('Authorization', `Bearer ${intruderToken}`);

    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
    // Nothing of the owner's leaks through the refusal either.
    for (const secret of ['apple', 'a round fruit', 'яблоко', 'EN (RU)']) {
      expect(JSON.stringify(res.body)).not.toContain(secret);
    }

    const dictionary = await prisma.dictionary.findUnique({
      where: { id: owner.dictionary.id },
      include: { words: { include: { definitions: { include: { translation: true, images: true } } } } },
    });
    expect(dictionary).toMatchObject({
      name: 'EN (RU)',
      targetLanguage: 'en',
      baseLanguage: 'ru',
      words: [{ id: wordId, text: 'apple', definitions: [{ id: definitionId, text: 'a round fruit', translation: { text: 'яблоко' }, images: [{ id: imageId }] }] }],
    });
    const ownerState = await prisma.userState.findUnique({ where: { userId: owner.user.id } });
    expect(ownerState?.activeDictionaryId).toBe(owner.dictionary.id);
    expect(await prisma.word.count({ where: { id: intruderWordId } })).toBe(1);

    // A refused request must not reach the owner's open tabs either; an echo marks the end of the stream so far.
    const marker = await request(app)
      .post('/api/v1/echo')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ message: 'end of attempt' });
    expect(marker.status).toBe(200);
    await expect.poll(() => ownerMessages.some((message) => message.type === 'echo'), { timeout: 5000 }).toBe(true);
    expect(ownerMessages.filter((message) => message.type !== 'echo')).toEqual([]);
  });
});
