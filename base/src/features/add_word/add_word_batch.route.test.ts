import type { Dictionary, PrismaClient, Word } from '@prisma/client';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type mockDeep, mockReset } from 'vitest-mock-extended';
import app from '../../app';
import { env } from '../../core/env';
import { appEvents, Events } from '../../core/events';
import { prisma } from '../../prisma';
import * as eventBusService from '../event_bus/event_bus.service';
import { releaseWordQuota, reserveWordQuota } from '../limits/quota.service';

vi.mock('../../prisma');
vi.mock('../event_bus/event_bus.service', () => ({
  publishEvent: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../limits/quota.service', () => ({
  reserveWordQuota: vi.fn(),
  releaseWordQuota: vi.fn(),
}));

const prismaMock = prisma as unknown as ReturnType<typeof mockDeep<PrismaClient>>;

describe('POST /api/v1/add_word/batch', () => {
  const JWT_SECRET = env.JWT_SECRET;
  const userId = 10;
  const username = 'testuser';
  const token = jwt.sign({ id: userId, username }, JWT_SECRET, { expiresIn: '1h' });

  beforeEach(() => {
    mockReset(prismaMock);
    vi.clearAllMocks();
    // Unlimited unless a test says otherwise.
    vi.mocked(reserveWordQuota).mockImplementation(async (_userId, requested) => requested);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should return 401 if no auth token is provided', async () => {
    const res = await request(app)
      .post('/api/v1/add_word/batch')
      .send({ words: ['apple'] });

    expect(res.status).toBe(401);
  });

  it('should return 400 if words is missing or not an array', async () => {
    const res = await request(app)
      .post('/api/v1/add_word/batch')
      .set('Authorization', `Bearer ${token}`)
      .send({ words: 'not-an-array' });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Words list is required and cannot be empty');
  });

  it('should return 400 if words array contains only blank strings', async () => {
    const res = await request(app)
      .post('/api/v1/add_word/batch')
      .set('Authorization', `Bearer ${token}`)
      .send({ words: ['   ', ''] });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('At least one valid word is required');
  });

  it('should return 404 if dictionary is not found for user', async () => {
    prismaMock.dictionary.findFirst.mockResolvedValue(null);

    const res = await request(app)
      .post('/api/v1/add_word/batch')
      .set('Authorization', `Bearer ${token}`)
      .send({ words: ['hello'], dictionaryId: 999 });

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('Dictionary not found');
  });

  it('should successfully add new words and emit WORDS_LIST_ADDED events', async () => {
    const emitSpy = vi.spyOn(appEvents, 'emit');

    prismaMock.dictionary.findFirst.mockResolvedValue({
      id: 5,
      userId,
      name: 'English',
      targetLanguage: 'en',
      baseLanguage: 'ru',
      createdAt: new Date(),
    } as Dictionary);

    prismaMock.word.findMany.mockResolvedValue([]);
    prismaMock.word.createManyAndReturn.mockResolvedValue([
      { id: 101, dictionaryId: 5, text: 'cat' } as Word,
      { id: 102, dictionaryId: 5, text: 'dog' } as Word,
    ]);

    const res = await request(app)
      .post('/api/v1/add_word/batch')
      .set('Authorization', `Bearer ${token}`)
      .send({ words: ['Cat', ' Dog '], dictionaryId: 5 });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      message: 'Words processed successfully',
      addedCount: 2,
      duplicateCount: 0,
      limitedCount: 0,
    });

    expect(prismaMock.word.createManyAndReturn).toHaveBeenCalledWith({
      data: [
        { dictionaryId: 5, text: 'cat' },
        { dictionaryId: 5, text: 'dog' },
      ],
      select: {
        id: true,
        text: true,
        dictionaryId: true,
      },
      skipDuplicates: true,
    });

    expect(emitSpy).toHaveBeenCalledTimes(1);
    expect(emitSpy).toHaveBeenCalledWith(Events.WORDS_LIST_ADDED, {
      userId,
      username,
      dictionaryId: 5,
      words: [
        { wordId: 101, wordText: 'cat' },
        { wordId: 102, wordText: 'dog' },
      ],
    });
  });

  it('should handle duplicate words in DB and within the same batch by publishing Mercure duplicate event', async () => {
    const emitSpy = vi.spyOn(appEvents, 'emit');

    prismaMock.dictionary.findFirst.mockResolvedValue({
      id: 5,
      userId,
      name: 'English',
      targetLanguage: 'en',
      baseLanguage: 'ru',
      createdAt: new Date(),
    } as Dictionary);

    // 'cat' exists in DB
    prismaMock.word.findMany.mockResolvedValue([
      { id: 101, text: 'cat' } as Word,
    ]);

    prismaMock.word.createManyAndReturn.mockResolvedValue([
      { id: 102, dictionaryId: 5, text: 'dog' } as Word,
    ]);

    // Batch contains 'cat' (in DB), 'dog' (new), and 'dog' again (duplicate within input batch)
    const res = await request(app)
      .post('/api/v1/add_word/batch')
      .set('Authorization', `Bearer ${token}`)
      .send({ words: ['cat', 'dog', 'Dog'], dictionaryId: 5 });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      message: 'Words processed successfully',
      addedCount: 1,
      duplicateCount: 2,
      limitedCount: 0,
    });

    expect(prismaMock.word.createManyAndReturn).toHaveBeenCalledWith({
      data: [{ dictionaryId: 5, text: 'dog' }],
      select: {
        id: true,
        text: true,
        dictionaryId: true,
      },
      skipDuplicates: true,
    });

    expect(eventBusService.publishEvent).toHaveBeenCalledWith(username, {
      version: 'v1',
      type: 'dictionary_add_duplicate',
      words: ['cat', 'dog'],
    });

    expect(emitSpy).toHaveBeenCalledTimes(1);
    expect(emitSpy).toHaveBeenCalledWith(Events.WORDS_LIST_ADDED, {
      userId,
      username,
      dictionaryId: 5,
      words: [
        { wordId: 102, wordText: 'dog' },
      ],
    });
  });

  describe('anonymous daily word limit', () => {
    const dictionary = { id: 5, userId, name: 'English', targetLanguage: 'en', baseLanguage: 'ru', createdAt: new Date() } as Dictionary;
    const send = (words: string[]) =>
      request(app).post('/api/v1/add_word/batch').set('Authorization', `Bearer ${token}`).send({ words, dictionaryId: 5 });

    beforeEach(() => {
      prismaMock.dictionary.findFirst.mockResolvedValue(dictionary);
      prismaMock.word.findMany.mockResolvedValue([]);
    });

    it('adds only the words that fit into the quota and reports the rest', async () => {
      vi.mocked(reserveWordQuota).mockResolvedValue(1);
      prismaMock.word.createManyAndReturn.mockResolvedValue([{ id: 101, dictionaryId: 5, text: 'cat' } as Word]);

      const res = await send(['cat', 'dog', 'owl']);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ addedCount: 1, limitedCount: 2 });
      expect(reserveWordQuota).toHaveBeenCalledWith(userId, 3);
      expect(prismaMock.word.createManyAndReturn).toHaveBeenCalledWith(
        expect.objectContaining({ data: [{ dictionaryId: 5, text: 'cat' }] })
      );
    });

    it('answers 429 without touching the database when the quota is used up', async () => {
      vi.mocked(reserveWordQuota).mockResolvedValue(0);

      const res = await send(['cat']);

      expect(res.status).toBe(429);
      expect(res.body.code).toBe('WORD_QUOTA_EXCEEDED');
      expect(prismaMock.word.createManyAndReturn).not.toHaveBeenCalled();
    });

    it('does not charge duplicates against the quota', async () => {
      prismaMock.word.findMany.mockResolvedValue([{ text: 'cat' } as Word]);

      const res = await send(['cat']);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ addedCount: 0, duplicateCount: 1, limitedCount: 0 });
      expect(reserveWordQuota).toHaveBeenCalledWith(userId, 0);
    });

    it('gives the quota back when a concurrent request created a word first', async () => {
      prismaMock.word.createManyAndReturn.mockResolvedValue([{ id: 101, dictionaryId: 5, text: 'cat' } as Word]);

      await send(['cat', 'dog']);

      expect(releaseWordQuota).toHaveBeenCalledWith(userId, 1);
    });
  });
});
