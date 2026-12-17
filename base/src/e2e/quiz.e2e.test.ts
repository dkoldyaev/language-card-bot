import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import app from '../app';
import { prisma } from '../prisma';
import type { TMessage } from '../types/message';
import { clearDatabase, setupMercureListener, setupTestUser, type TestSetup, teardownMercureListener, waitForMercureMessage } from './helpers';

type Card = { type: 'quiz_card'; wordId: number; definition: { id: number; text: string; translation: string | null } };

describe('Quiz E2E', () => {
  const testUsername = 'quiz_user';
  let setup: TestSetup;
  let dictionaryId: number;
  let reader: ReadableStreamDefaultReader<Uint8Array>;
  let messages: TMessage[] = [];
  let streamPromise: Promise<void>;

  const quiz = (action: string, body: object = {}) =>
    request(app).post(`/api/v1/quiz/${action}`).set('Authorization', `Bearer ${setup.token}`).send({ dictionaryId, ...body });
  const state = () => prisma.userState.findUniqueOrThrow({ where: { userId: setup.user.id } });

  /** A word with the given definitions; a definition is `[text, translation?]`. */
  async function addWord(text: string, definitions: Array<[string, string?]>, inDictionary = dictionaryId) {
    return prisma.word.create({
      data: {
        dictionaryId: inDictionary,
        text,
        definitions: {
          create: definitions.map(([definition, translation]) => ({
            text: definition,
            ...(translation && { translation: { create: { text: translation } } }),
          })),
        },
      },
      include: { definitions: { orderBy: { id: 'asc' } } },
    });
  }

  async function start(): Promise<Card> {
    const res = await quiz('start');
    expect(res.status).toBe(200);
    return res.body.card;
  }

  beforeEach(async () => {
    await clearDatabase();
    setup = await setupTestUser(testUsername);
    dictionaryId = setup.dictionary.id;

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

  it('does not start without a word that has a definition', async () => {
    expect(await quiz('start')).toMatchObject({ status: 400, body: { error: 'Not enough words in dictionary to start quiz' } });

    // Words still waiting for their definitions cannot be asked either.
    await addWord('apple', []);
    expect((await quiz('start')).status).toBe(400);
    expect(await state()).toMatchObject({ currentWordId: null, currentDefinitionId: null });
  });

  it('starts with a card of the dictionary, remembered for the next visit and shown in every tab', async () => {
    const word = await addWord('apple', [['a round fruit', 'яблоко']]);

    const card = await start();

    expect(card).toEqual({
      version: 'v1',
      type: 'quiz_card',
      wordId: word.id,
      definition: { id: word.definitions[0].id, text: 'a round fruit', translation: 'яблоко', images: [] },
    });
    expect(await state()).toMatchObject({
      activeDictionaryId: dictionaryId,
      currentWordId: word.id,
      currentDefinitionId: word.definitions[0].id,
      showVariants: false,
      showDefinitionTranslation: false,
    });
    expect(await waitForMercureMessage(messages, (m) => m.type === 'quiz_card')).toEqual(card);
  });

  it('offers the right word among up to four others of the same dictionary', async () => {
    const words = ['apple', 'pear', 'plum', 'kiwi', 'lime', 'fig', 'date'];
    for (const text of words) await addWord(text, [[`definition of ${text}`]]);
    // A second dictionary of the same learner: its words must never be offered here.
    const other = await prisma.dictionary.create({ data: { userId: setup.user.id, name: 'ES', targetLanguage: 'es', baseLanguage: 'en' } });
    await addWord('hola', [['greeting']], other.id);
    const card = await start();
    const correct = words.find((text) => card.definition.text === `definition of ${text}`);

    const res = await quiz('variants');

    expect(res.status).toBe(200);
    const variants: string[] = res.body.variants;
    expect(variants).toHaveLength(5);
    expect(new Set(variants).size).toBe(5);
    expect(variants).toContain(correct);
    for (const variant of variants) expect(words).toContain(variant);
    expect((await state()).showVariants).toBe(true);
    expect(await waitForMercureMessage(messages, (m) => m.type === 'quiz_variants')).toMatchObject({ variants });
  });

  it('translates the definition on the card, once it has a translation', async () => {
    const word = await addWord('apple', [['a round fruit']]);
    await start();
    expect((await quiz('translate_definition')).status).toBe(404);
    expect((await state()).showDefinitionTranslation).toBe(false);

    // The translation arrives later, as it does from the translator.
    await prisma.definitionTranslation.create({ data: { definitionId: word.definitions[0].id, text: 'круглый фрукт' } });
    const res = await quiz('translate_definition');

    expect(res.body).toMatchObject({ translation: 'круглый фрукт' });
    expect((await state()).showDefinitionTranslation).toBe(true);
    expect(await waitForMercureMessage(messages, (m) => m.type === 'quiz_definition_translation')).toMatchObject({ translation: 'круглый фрукт' });
  });

  it('judges a typed answer against the word on the card and records every attempt', async () => {
    const word = await addWord('strawberry', [['a red berry']]);
    await start();

    const answers: Array<[string, string]> = [
      ['  StrawBerry ', 'SUCCESS'],
      ['strawbery', 'CLOSE_MATCH'], // one typo
      ['strawbrey', 'CLOSE_MATCH'], // two typos: allowed in a long word
      ['stabery', 'INCORRECT'], // three typos
    ];
    for (const [suggestion, expected] of answers) {
      const since = messages.length;
      const res = await quiz('answer', { suggestion });
      expect(res.status, suggestion).toBe(200);
      expect(res.body.evaluation.result, suggestion).toBe(expected);
      const event = await waitForMercureMessage(messages, (m) => m.type === 'quiz_answer_evaluation', since);
      expect(event).toMatchObject({ result: expected, suggestion: suggestion.trim() });
    }

    const attempts = await prisma.quizAttempt.findMany({ where: { userId: setup.user.id }, orderBy: { id: 'asc' } });
    expect(attempts.map((a) => [a.wordId, a.result])).toEqual(answers.map(([, result]) => [word.id, result]));
  });

  it('allows one typo in a short word, not two', async () => {
    await addWord('pear', [['a fruit']]);
    await start();

    expect((await quiz('answer', { suggestion: 'peer' })).body.evaluation.result).toBe('CLOSE_MATCH');
    expect((await quiz('answer', { suggestion: 'beer' })).body.evaluation.result).toBe('INCORRECT');
  });

  it('refuses an answer when no card is shown', async () => {
    await addWord('apple', [['a fruit']]);

    expect((await quiz('answer', { suggestion: 'apple' })).status).toBe(400);
    expect(await prisma.quizAttempt.count()).toBe(0);
  });

  it('the next card is another word, with a clean card', async () => {
    await addWord('apple', [['a red fruit']]);
    await addWord('pear', [['a green fruit']]);
    const first = await start();
    await quiz('variants');

    const res = await quiz('next_card');

    expect(res.status).toBe(200);
    const next: Card = res.body.card;
    expect(next.wordId).not.toBe(first.wordId);
    expect(await state()).toMatchObject({ currentWordId: next.wordId, currentDefinitionId: next.definition.id, showVariants: false });
  });

  it('with a single word the next card is that word again', async () => {
    const word = await addWord('apple', [['a red fruit']]);
    await start();

    const res = await quiz('next_card');

    expect(res.body.card.wordId).toBe(word.id);
  });

  it('another definition of the same word replaces the one on the card', async () => {
    const word = await addWord('pear', [['a green fruit', 'зелёный фрукт'], ['a sweet fruit', 'сладкий фрукт']]);
    const first = await start();
    expect((await quiz('translate_definition')).status).toBe(200);

    const res = await quiz('next_definition');

    expect(res.status).toBe(200);
    const next: Card = res.body.card;
    expect(next.wordId).toBe(word.id);
    expect(next.definition.id).not.toBe(first.definition.id);
    expect(word.definitions.map((d) => d.id)).toContain(next.definition.id);
    expect(await state()).toMatchObject({ currentWordId: word.id, currentDefinitionId: next.definition.id, showDefinitionTranslation: false });
  });
});
