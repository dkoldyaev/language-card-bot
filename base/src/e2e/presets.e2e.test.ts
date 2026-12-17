import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import app from '../app';
import { prisma } from '../prisma';
import type { TMessage } from '../types/message';
import {
  clearDatabase,
  setupAdminUser,
  setupMercureListener,
  setupTestUser,
  stubDefinerAndTranslator,
  stubTranslation,
  type TestSetup,
  teardownMercureListener,
  waitForMercureMessages,
} from './helpers';

describe('Presets E2E', () => {
  const regularUsername = 'e2e_regular_user';
  let regular: TestSetup;
  let admin: TestSetup;
  let reader: ReadableStreamDefaultReader<Uint8Array>;
  let messages: TMessage[] = [];
  let streamPromise: Promise<void>;
  let stub: { restore: () => void };

  const as = (who: TestSetup, req: request.Test) => req.set('Authorization', `Bearer ${who.token}`);
  /** A preset definition the preset brings no translation, tags or levels for. */
  const def = (text: string) => ({ text, translations: {}, tags: [], levels: [] });
  const createPreset = (body: object) => as(admin, request(app).post('/api/v1/preset')).send({ type: 'word-definition', ...body });
  const listTitles = async (query = '') =>
    ((await as(regular, request(app).get(`/api/v1/preset${query}`))).body.presets as { title: string }[]).map((p) => p.title).sort();
  const apply = (presetId: number, dictionaryId = regular.dictionary.id) =>
    as(regular, request(app).post('/api/v1/preset/apply_preset')).send({ presetId, dictionaryId });
  const dictionaryContent = async () =>
    (
      await prisma.word.findMany({
        where: { dictionaryId: regular.dictionary.id },
        include: { presets: true, definitions: { include: { presets: true, translation: true }, orderBy: { text: 'asc' } } },
        orderBy: { text: 'asc' },
      })
    ).map((w) => ({
      word: w.text,
      presets: w.presets.map((p) => p.title),
      definitions: w.definitions.map((d) => ({ text: d.text, presets: d.presets.map((p) => p.title), translation: d.translation?.text ?? null })),
    }));

  beforeEach(async () => {
    await clearDatabase();
    stub = stubDefinerAndTranslator();
    regular = await setupTestUser(regularUsername);
    admin = await setupAdminUser('e2e_admin_user');

    const sse = await setupMercureListener(regularUsername);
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

  it('only an admin can create, change or delete a preset', async () => {
    const body = { title: 'Pack', for_language: 'en', type: 'word-definition', body: [{ word: 'test', definitions: [def('a procedure')] }] };
    const created = await createPreset(body);
    expect(created.status).toBe(201);
    const id = created.body.preset.id;

    const attempts = [
      as(regular, request(app).post('/api/v1/preset')).send({ ...body, title: 'Mine' }),
      as(regular, request(app).put(`/api/v1/preset/${id}`)).send({ title: 'Hijacked' }),
      as(regular, request(app).delete(`/api/v1/preset/${id}`)),
    ];
    for (const res of await Promise.all(attempts)) {
      expect(res.status).toBe(403);
      expect(res.body.error).toBe('Forbidden: Admin access required');
    }
    expect(await prisma.preset.findMany({ select: { title: true } })).toEqual([{ title: 'Pack' }]);
  });

  it('the catalogue learners see follows what the admin creates, renames and deletes', async () => {
    // The learner has the (cached) catalogue open before every change.
    expect(await listTitles()).toEqual([]);

    const verbs = (await createPreset({ title: 'English Verbs', for_language: 'en', body: [{ word: 'run', definitions: [def('move swiftly')] }] })).body.preset;
    await createPreset({ title: 'Spanish Basics', for_language: 'es', body: [{ word: 'hola', definitions: [def('hello')] }] });
    expect(await listTitles()).toEqual(['English Verbs', 'Spanish Basics']);
    expect(await listTitles('?for_language=es')).toEqual(['Spanish Basics']);

    expect((await as(regular, request(app).get(`/api/v1/preset/${verbs.id}`))).body.preset).toMatchObject({ title: 'English Verbs', for_language: 'en' });
    expect((await as(admin, request(app).put(`/api/v1/preset/${verbs.id}`)).send({ title: 'Common Verbs' })).status).toBe(200);
    expect(await listTitles('?for_language=en')).toEqual(['Common Verbs']);
    expect((await as(regular, request(app).get(`/api/v1/preset/${verbs.id}`))).body.preset.title).toBe('Common Verbs');

    expect((await as(admin, request(app).delete(`/api/v1/preset/${verbs.id}`))).status).toBe(200);
    expect(await listTitles()).toEqual(['Spanish Basics']);
    expect((await as(regular, request(app).get(`/api/v1/preset/${verbs.id}`))).status).toBe(404);
  });

  it('applying a preset fills the dictionary, live, keeping the translations the preset brings', async () => {
    const preset = (
      await createPreset({
        title: 'Essentials',
        for_language: 'en',
        body: [
          {
            word: 'sunshine',
            definitions: [
              { text: 'Direct sunlight', translations: { ru: 'прямой солнечный свет', de: 'direktes Sonnenlicht' }, tags: [], levels: [] },
              def('Cheerfulness'),
            ],
          },
          { word: 'water', definitions: [def('A clear liquid')] },
        ],
      })
    ).body.preset;

    const res = await apply(preset.id);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, wordsCount: 2, definitionsCount: 3 });

    const [processing] = await waitForMercureMessages(messages, (m) => m.type === 'dictionary_add_processing', 1);
    expect(processing.type === 'dictionary_add_processing' && processing.words.map((w) => w.word).sort()).toEqual(['sunshine', 'water']);
    await waitForMercureMessages(messages, (m) => m.type === 'dictionary_add_definitions_received', 3);
    const [sync] = await waitForMercureMessages(messages, (m) => m.type === 'dictionaries_sync', 1);
    expect(sync).toMatchObject({ dictionaries: [{ id: regular.dictionary.id, wordCount: 2 }] });

    // Let the translations that are still missing arrive, then check what the learner keeps.
    await waitForMercureMessages(messages, (m) => m.type === 'definition_translate_loaded', 3);
    await expect
      .poll(dictionaryContent, { timeout: 5000 })
      .toEqual([
        {
          word: 'sunshine',
          presets: ['Essentials'],
          definitions: [
            { text: 'Cheerfulness', presets: ['Essentials'], translation: stubTranslation('Cheerfulness', 'en', 'ru') },
            { text: 'Direct sunlight', presets: ['Essentials'], translation: 'прямой солнечный свет' },
          ],
        },
        {
          word: 'water',
          presets: ['Essentials'],
          definitions: [{ text: 'A clear liquid', presets: ['Essentials'], translation: stubTranslation('A clear liquid', 'en', 'ru') }],
        },
      ]);
    // Nothing overwrites the preset's own translation afterwards.
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect((await dictionaryContent())[0].definitions[1].translation).toBe('прямой солнечный свет');
  });

  it('a preset reuses the words and definitions the learner already has', async () => {
    await prisma.word.create({
      data: { dictionaryId: regular.dictionary.id, text: 'apple', definitions: { create: { text: 'A round edible fruit' } } },
    });
    const preset = (
      await createPreset({ title: 'Fruits', for_language: 'en', body: [{ word: 'apple', definitions: [def('a round edible fruit'), def('A tech company')] }] })
    ).body.preset;

    const res = await apply(preset.id);

    expect(res.body).toMatchObject({ success: true, wordsCount: 0, definitionsCount: 1 });
    const content = await dictionaryContent();
    expect(content).toHaveLength(1);
    expect(content[0]).toMatchObject({ word: 'apple', presets: ['Fruits'] });
    expect(content[0].definitions.map((d) => [d.text, d.presets])).toEqual([
      ['A round edible fruit', ['Fruits']],
      ['A tech company', ['Fruits']],
    ]);

    // Applying it again changes nothing.
    expect((await apply(preset.id)).body).toMatchObject({ wordsCount: 0, definitionsCount: 0 });
    expect((await dictionaryContent()).map((w) => w.definitions.length)).toEqual([2]);
  });

  it('refuses a preset for another language than the dictionary teaches', async () => {
    const preset = (await createPreset({ title: 'Spanish', for_language: 'es', body: [{ word: 'hola', definitions: [def('hello')] }] })).body.preset;

    const res = await apply(preset.id);

    expect(res.status).toBe(400);
    expect(await dictionaryContent()).toEqual([]);
  });
});
