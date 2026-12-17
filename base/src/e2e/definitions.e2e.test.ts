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
  stubTranslation,
  type TestSetup,
  teardownMercureListener,
  waitForMercureMessage,
} from './helpers';

/** The translation a definition gets, as announced to the open page. */
const translationLoaded = (definitionId: number, translation: string) => (m: TMessage) =>
  m.type === 'definition_translate_loaded' &&
  m.words.some((w) => w.definitions.some((d) => d.id === definitionId && d.translation === translation));

describe('Definitions E2E', () => {
  const testUsername = 'def_user';
  let setup: TestSetup;
  let reader: ReadableStreamDefaultReader<Uint8Array>;
  let messages: TMessage[] = [];
  let streamPromise: Promise<void>;
  let stub: { restore: () => void };
  let wordId: number;

  const send = (req: request.Test) => req.set('Authorization', `Bearer ${setup.token}`);
  const stored = (id: number) => prisma.definition.findUnique({ where: { id }, include: { translation: true } });

  beforeEach(async () => {
    await clearDatabase();
    stub = stubDefinerAndTranslator();
    setup = await setupTestUser(testUsername);
    wordId = (await prisma.word.create({ data: { text: 'apple', dictionaryId: setup.dictionary.id } })).id;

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

  it('a definition the learner writes is shown live and translated', async () => {
    const add = await send(request(app).post('/api/v1/definition_add')).send({ wordId, text: 'A fruit' });

    expect(add.status).toBe(200);
    const definitionId = add.body.definitionId;
    const announced = await waitForMercureMessage(messages, (m) => m.type === 'dictionary_add_definitions_received');
    expect(announced).toMatchObject({ words: [{ wordId, word: 'apple', definitions: [{ id: definitionId, text: 'A fruit' }] }] });

    await waitForMercureMessage(messages, translationLoaded(definitionId, stubTranslation('A fruit', 'en', 'ru')));
    expect(await stored(definitionId)).toMatchObject({ text: 'A fruit', translation: { text: stubTranslation('A fruit', 'en', 'ru') } });
  });

  it('editing a definition translates the new text again', async () => {
    const definitionId = (await send(request(app).post('/api/v1/definition_add')).send({ wordId, text: 'A fruit' })).body.definitionId;
    await waitForMercureMessage(messages, translationLoaded(definitionId, stubTranslation('A fruit', 'en', 'ru')));

    const edit = await send(request(app).put(`/api/v1/definition_edit/${definitionId}`)).send({ text: 'A round fruit' });

    expect(edit.status).toBe(200);
    await waitForMercureMessage(messages, translationLoaded(definitionId, stubTranslation('A round fruit', 'en', 'ru')));
    expect(await stored(definitionId)).toMatchObject({
      text: 'A round fruit',
      translation: { text: stubTranslation('A round fruit', 'en', 'ru') },
    });
  });

  it('a translation the learner corrects is kept and reaches other open tabs', async () => {
    const definitionId = (await send(request(app).post('/api/v1/definition_add')).send({ wordId, text: 'A fruit' })).body.definitionId;
    await waitForMercureMessage(messages, translationLoaded(definitionId, stubTranslation('A fruit', 'en', 'ru')));

    const edit = await send(request(app).put(`/api/v1/definition_translate_edit/${definitionId}`)).send({ text: 'Фрукт' });

    expect(edit.status).toBe(200);
    await waitForMercureMessage(messages, translationLoaded(definitionId, 'Фрукт'));
    expect(await stored(definitionId)).toMatchObject({ text: 'A fruit', translation: { text: 'Фрукт' } });
  });

  it('deleting a definition removes it with its translation and leaves the word', async () => {
    const definitionId = (await send(request(app).post('/api/v1/definition_add')).send({ wordId, text: 'A fruit' })).body.definitionId;
    await waitForMercureMessage(messages, translationLoaded(definitionId, stubTranslation('A fruit', 'en', 'ru')));

    const res = await send(request(app).delete(`/api/v1/definition_delete/${definitionId}`));

    expect(res.status).toBe(200);
    expect(await stored(definitionId)).toBeNull();
    expect(await prisma.definitionTranslation.count({ where: { definitionId } })).toBe(0);
    expect(await prisma.word.findUnique({ where: { id: wordId } })).toMatchObject({ text: 'apple' });
  });

  it('refuses an empty definition and leaves the word as it was', async () => {
    const add = await send(request(app).post('/api/v1/definition_add')).send({ wordId, text: '' });

    expect(add.status).toBe(400);
    expect(await prisma.definition.count({ where: { wordId } })).toBe(0);
  });
});
