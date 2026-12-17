import { UserFeature } from '@prisma/client';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import app from '../app';
import { setUserFeature } from '../features/user_features/user_features.service';
import { prisma } from '../prisma';
import type { TMessage } from '../types/message';
import { clearDatabase, setupMercureListener, setupTestUser, type TestSetup, teardownMercureListener, waitForMercureMessage } from './helpers';

describe('Dictionary E2E', () => {
  const testUsername = 'dict_user';
  let setup: TestSetup;
  let reader: ReadableStreamDefaultReader<Uint8Array>;
  let messages: TMessage[] = [];
  let streamPromise: Promise<void>;

  const send = (req: request.Test) => req.set('Authorization', `Bearer ${setup.token}`);
  const activeDictionaryId = async () =>
    (await prisma.userState.findUniqueOrThrow({ where: { userId: setup.user.id } })).activeDictionaryId;

  async function addSecondDictionary(name: string) {
    await setUserFeature(setup.user.id, UserFeature.MULTIPLE_DICTIONARIES, true);
    const res = await send(request(app).post('/api/v1/dictionaries')).send({ name, targetLanguage: 'es', baseLanguage: 'en' });
    expect(res.status).toBe(201);
    return res.body.dictionary as { id: number };
  }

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

  it('lists the words of the asked dictionary only, in the order added, with definitions and translations', async () => {
    const other = await addSecondDictionary('Spanish');
    await prisma.word.create({ data: { dictionaryId: other.id, text: 'hola' } });
    for (const [text, definition, translation] of [
      ['zebra', 'a striped animal', 'зебра'],
      ['apple', 'a round fruit', null],
    ] as const) {
      await prisma.word.create({
        data: {
          dictionaryId: setup.dictionary.id,
          text,
          definitions: { create: { text: definition, ...(translation && { translation: { create: { text: translation } } }) } },
        },
      });
    }

    const res = await send(request(app).get(`/api/v1/dictionary?dictionaryId=${setup.dictionary.id}`));

    expect(res.status).toBe(200);
    expect(res.body.dictionaryInfo).toEqual({ id: setup.dictionary.id, name: 'EN (RU)', targetLanguage: 'en', baseLanguage: 'ru' });
    expect(
      res.body.dictionary.map((w: { text: string; definitions: { text: string; translation: { text: string } | null }[] }) => [
        w.text,
        w.definitions.map((d) => [d.text, d.translation?.text ?? null]),
      ]),
    ).toEqual([
      ['zebra', [['a striped animal', 'зебра']]],
      ['apple', [['a round fruit', null]]],
    ]);
  });

  it('renames a dictionary and changes its languages, and other tabs hear of it', async () => {
    const res = await send(request(app).patch(`/api/v1/dictionaries/${setup.dictionary.id}`)).send({ name: 'My words', targetLanguage: 'de' });

    expect(res.status).toBe(200);
    expect(await prisma.dictionary.findUnique({ where: { id: setup.dictionary.id } })).toMatchObject({
      name: 'My words',
      targetLanguage: 'de',
      baseLanguage: 'ru',
    });
    const sync = await waitForMercureMessage(messages, (m) => m.type === 'dictionaries_sync');
    expect(sync).toMatchObject({ dictionaries: [{ id: setup.dictionary.id, name: 'My words', targetLanguage: 'de' }] });
  });

  it('refuses the same language to learn and to explain in', async () => {
    const res = await send(request(app).patch(`/api/v1/dictionaries/${setup.dictionary.id}`)).send({ targetLanguage: 'ru' });

    expect(res.status).toBe(400);
    expect(await prisma.dictionary.findUnique({ where: { id: setup.dictionary.id } })).toMatchObject({ targetLanguage: 'en', baseLanguage: 'ru' });
  });

  it('selecting a dictionary makes it the one being learnt, in every tab', async () => {
    const spanish = await addSecondDictionary('Spanish');

    const res = await send(request(app).post(`/api/v1/dictionaries/${spanish.id}/select`));

    expect(res.status).toBe(200);
    expect(await activeDictionaryId()).toBe(spanish.id);
    const sync = await waitForMercureMessage(messages, (m) => m.type === 'state_sync');
    expect(sync).toMatchObject({ activeDictionaryId: spanish.id, activeDictionary: { name: 'Spanish', targetLanguage: 'es' } });
  });

  it('deleting the active dictionary removes its words and makes another one active', async () => {
    const spanish = await addSecondDictionary('Spanish');
    await prisma.word.create({ data: { dictionaryId: setup.dictionary.id, text: 'apple' } });

    const res = await send(request(app).delete(`/api/v1/dictionaries/${setup.dictionary.id}`));

    expect(res.status).toBe(200);
    expect(await prisma.word.count({ where: { dictionaryId: setup.dictionary.id } })).toBe(0);
    expect(await activeDictionaryId()).toBe(spanish.id);
    const list = await send(request(app).get('/api/v1/dictionaries'));
    expect(list.body).toMatchObject({ activeDictionaryId: spanish.id, dictionaries: [{ id: spanish.id, isActive: true }] });
    expect(list.body.dictionaries).toHaveLength(1);
  });

  it('deleting a dictionary that is not active keeps the active one', async () => {
    const spanish = await addSecondDictionary('Spanish');

    expect((await send(request(app).delete(`/api/v1/dictionaries/${spanish.id}`))).status).toBe(200);

    expect(await activeDictionaryId()).toBe(setup.dictionary.id);
  });
});
