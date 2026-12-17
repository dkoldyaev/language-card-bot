import { UserFeature } from '@prisma/client';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import app from '../app';
import { env } from '../core/env';
import { deleteAbandonedAnonymousUsers } from '../features/auth/anonymous_cleanup.service';
import { setUserFeature } from '../features/user_features/user_features.service';
import { prisma } from '../prisma';
import { clearDatabase, stubDefinerAndTranslator } from './helpers';

const DAY_MS = 24 * 60 * 60 * 1000;

async function waitFor(condition: () => Promise<boolean>) {
  const deadline = Date.now() + 5000;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error('Condition not met within 5000 ms');
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

async function startAnonymousSession() {
  const res = await request(app).post('/api/v1/auth/anonymous');
  expect(res.status).toBe(201);
  return res.body as { token: string; user: { id: number } };
}

async function createDictionary(token: string) {
  return request(app)
    .post('/api/v1/dictionaries')
    .set('Authorization', `Bearer ${token}`)
    .send({ targetLanguage: 'en', baseLanguage: 'ru' });
}

describe('Anonymous accounts E2E', () => {
  beforeEach(async () => {
    await clearDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('renews a session so it keeps working and records the visit', async () => {
    const { token, user } = await startAnonymousSession();
    await prisma.user.update({ where: { id: user.id }, data: { lastSeenAt: new Date(Date.now() - 30 * DAY_MS) } });

    const refreshed = await request(app).post('/api/v1/auth/refresh').set('Authorization', `Bearer ${token}`);

    expect(refreshed.status).toBe(200);
    expect(jwt.verify(refreshed.body.token, env.JWT_SECRET)).toMatchObject({ id: user.id });
    const me = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${refreshed.body.token}`);
    expect(me.body.user).toMatchObject({ id: user.id, isAnonymous: true });
    const stored = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(Date.now() - stored.lastSeenAt.getTime()).toBeLessThan(60_000);
  });

  it('a guest who used up the day\'s words can still ask again for definitions that failed', async () => {
    const stub = stubDefinerAndTranslator();
    try {
      const { token } = await startAnonymousSession();
      const dictionary = (await createDictionary(token)).body.dictionary;
      const limit = Number.parseInt(env.GUEST_AI_DAILY_LIMIT, 10);
      const words = Array.from({ length: limit }, (_, i) => `retry-word-${i}`);
      stub.unknownWords.add(words[0]);
      await request(app).post('/api/v1/add_word/batch').set('Authorization', `Bearer ${token}`).send({ words, dictionaryId: dictionary.id });
      const statusOf = async () => (await prisma.word.findFirstOrThrow({ where: { dictionaryId: dictionary.id, text: words[0] } })).definitionsStatus;
      await waitFor(async () => (await statusOf()) === 'NOT_FOUND');
      const quota = async () => (await request(app).get('/api/v1/settings/word-quota').set('Authorization', `Bearer ${token}`)).body;
      expect(await quota()).toEqual({ quota: { limit, remaining: 0 } });

      stub.unknownWords.delete(words[0]);
      const word = await prisma.word.findFirstOrThrow({ where: { dictionaryId: dictionary.id, text: words[0] } });
      const res = await request(app).post('/api/v1/add_word/retry').set('Authorization', `Bearer ${token}`).send({ wordIds: [word.id] });

      expect(res.status).toBe(200);
      await waitFor(async () => (await statusOf()) === 'READY');
      expect(await prisma.definition.count({ where: { wordId: word.id } })).toBe(2);
      expect(await quota()).toEqual({ quota: { limit, remaining: 0 } });
    } finally {
      stub.restore();
    }
  });

  it('answers 401 to a refresh for a user that no longer exists', async () => {
    const { token, user } = await startAnonymousSession();
    await prisma.user.delete({ where: { id: user.id } });

    const res = await request(app).post('/api/v1/auth/refresh').set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(401);
  });

  it('caps the words an anonymous user can add per day', async () => {
    const { token } = await startAnonymousSession();
    const dictionary = (await createDictionary(token)).body.dictionary;
    const limit = Number.parseInt(env.GUEST_AI_DAILY_LIMIT, 10);
    const words = Array.from({ length: limit + 2 }, (_, i) => `quota-word-${i}`);

    const batch = await request(app)
      .post('/api/v1/add_word/batch')
      .set('Authorization', `Bearer ${token}`)
      .send({ words, dictionaryId: dictionary.id });

    expect(batch.status).toBe(200);
    expect(batch.body).toMatchObject({ addedCount: limit, limitedCount: 2 });
    expect(await prisma.word.count({ where: { dictionaryId: dictionary.id } })).toBe(limit);

    const quota = await request(app).get('/api/v1/settings/word-quota').set('Authorization', `Bearer ${token}`);
    expect(quota.body).toEqual({ quota: { limit, remaining: 0 } });

    const single = await request(app)
      .post('/api/v1/add_word')
      .set('Authorization', `Bearer ${token}`)
      .send({ word: 'one-more', dictionaryId: dictionary.id });
    expect(single.status).toBe(429);
    expect(single.body.code).toBe('WORD_QUOTA_EXCEEDED');
  });

  it('gives a new user one dictionary until the multiple-dictionaries feature is enabled', async () => {
    const { token, user } = await startAnonymousSession();

    expect((await createDictionary(token)).status).toBe(201);
    expect((await createDictionary(token)).status).toBe(403);

    await setUserFeature(user.id, UserFeature.MULTIPLE_DICTIONARIES, true);
    expect((await createDictionary(token)).status).toBe(201);
    expect(await prisma.dictionary.count({ where: { userId: user.id } })).toBe(2);
  });

  it('cleans up only abandoned purely-anonymous users, with their data', async () => {
    const abandoned = await startAnonymousSession();
    const active = await startAnonymousSession();
    const linked = await startAnonymousSession();
    await createDictionary(abandoned.token);

    // Linking a sign-in method turns the anonymous account into a regular one.
    const register = await request(app)
      .post('/api/v1/auth/register')
      .set('Authorization', `Bearer ${linked.token}`)
      .send({ username: 'linked_after_anonymous' });
    expect(register.status).toBe(200);

    const longAgo = new Date(Date.now() - 200 * DAY_MS);
    await prisma.user.updateMany({
      where: { id: { in: [abandoned.user.id, linked.user.id] } },
      data: { lastSeenAt: longAgo },
    });

    await expect(deleteAbandonedAnonymousUsers(90)).resolves.toBe(1);

    const remaining = await prisma.user.findMany({ select: { id: true } });
    expect(remaining.map((u) => u.id).sort()).toEqual([active.user.id, linked.user.id].sort());
    expect(await prisma.dictionary.count({ where: { userId: abandoned.user.id } })).toBe(0);
  });
});
