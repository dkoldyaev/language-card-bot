import type { Dictionary, User, UserState } from '@prisma/client';
import request from 'supertest';
import app from '../app';
import { invalidateKeysByPattern } from '../core/cache';
import { env } from '../core/env';
import { dictionaryQueue } from '../features/add_word/add_word.queue';
import { presetBatchQueue, presetQueue } from '../features/preset/preset.queue';

import { prisma } from '../prisma';
import type { TMessage } from '../types/message';
import { createSseParser } from './sse';

export type TestUserWithRelations = User & {
  state: UserState | null;
  dictionaries: Dictionary[];
};

export interface TestSetup {
  token: string;
  user: TestUserWithRelations;
  dictionary: Dictionary;
}

export async function clearDatabase() {
  const deletePresetTasks = prisma.presetGenerationTask.deleteMany();
  const deletePresets = prisma.preset.deleteMany();
  const deleteUsers = prisma.user.deleteMany();
  await prisma.$transaction([deletePresetTasks, deletePresets, deleteUsers]);
  await dictionaryQueue.obliterate({ force: true });
  await presetQueue.obliterate({ force: true });
  await presetBatchQueue.obliterate({ force: true });
  // Quotas are counted per user id, and ids start over in a fresh database.
  await invalidateKeysByPattern('quota:*');
}

export async function setupAdminUser(username: string): Promise<TestSetup> {
  const data = await setupTestUser(username);
  await prisma.user.update({
    where: { id: data.user?.id },
    data: { isAdmin: true },
  });
  const loginRes = await request(app).post('/api/v1/auth/login').send({ username });
  const user = await prisma.user.findUnique({
    where: { id: data.user.id },
    include: { state: true, dictionaries: true },
  });
  if (!user) {
    throw new Error(`Failed to find test admin user ${username} after registration`);
  }
  return { token: loginRes.body.token, user, dictionary: data.dictionary };
}

export async function setupTestUser(username: string): Promise<TestSetup> {
  await request(app).post('/api/v1/auth/register').send({ username });
  const loginRes = await request(app).post('/api/v1/auth/login').send({ username });
  if (!loginRes.body?.token) {
    throw new Error(`Failed to login test user ${username}: status=${loginRes.status}, body=${JSON.stringify(loginRes.body)}`);
  }
  
  const email = username.includes('@') ? username : `${username}@test.local`;
  const userInDb = await prisma.user.findFirst({
    where: {
      OR: [
        { email },
        { accounts: { some: { provider: 'test-username', providerAccountId: username } } }
      ]
    },
    include: { state: true, dictionaries: true }
  });
  
  if (!userInDb) {
    throw new Error(`Failed to find test user ${username} after registration`);
  }

  const dictionary = await prisma.dictionary.create({
    data: {
      userId: userInDb.id,
      name: 'EN (RU)',
      targetLanguage: 'en',
      baseLanguage: 'ru',
    }
  });

  await prisma.userState.upsert({
    where: { userId: userInDb.id },
    update: { activeDictionaryId: dictionary.id },
    create: { userId: userInDb.id, activeDictionaryId: dictionary.id }
  });
  const refreshedUser = await prisma.user.findUnique({
    where: { id: userInDb.id },
    include: { state: true, dictionaries: true }
  });
  if (!refreshedUser) {
    throw new Error(`Failed to find test user ${username} after registration`);
  }
  
  return { token: loginRes.body.token, user: refreshedUser, dictionary };
}

export async function setupMercureListener(username: string): Promise<{ reader: ReadableStreamDefaultReader<Uint8Array>, messages: TMessage[], streamPromise: Promise<void> }> {
  const messages: TMessage[] = [];
  const subscriberToken = env.MERCURE_JWT;
  const mercureUrl = env.MERCURE_URL;
  const topic = `${env.BASE_DOMAIN}/v1/users/${username}`;
  const url = new URL(mercureUrl);
  url.searchParams.append('topic', topic);

  const originalFetchForE2E = global.fetch;
  const esRes = await originalFetchForE2E(url.toString(), {
    headers: {
      'Authorization': `Bearer ${subscriberToken}`,
      'Accept': 'text/event-stream'
    }
  });

  if (!esRes.ok) {
    throw new Error(`SSE fetch failed: ${esRes.status}`);
  }
  
  const reader = esRes.body?.getReader();
  if (!reader) {
    throw new Error('SSE response body is not readable');
  }
  const decoder = new TextDecoder();
  const parser = createSseParser((data) => messages.push(JSON.parse(data) as TMessage));

  const readStream = async () => {
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        parser.push(decoder.decode(value, { stream: true }));
      }
    } catch (_e) {
      // Ignore read errors from cancellation
    }
  };
  const streamPromise = readStream();

  // No pause needed: the hub registers the subscriber before it sends the response headers,
  // so anything published after fetch() resolved reaches this listener.
  return { reader, messages, streamPromise };
}

export async function teardownMercureListener(reader?: ReadableStreamDefaultReader<Uint8Array>, streamPromise?: Promise<void>) {
  if (reader) {
    await reader.cancel().catch(() => {});
  }
  if (streamPromise) {
    await streamPromise;
  }
}

const MERCURE_WAIT_TIMEOUT_MS = 5000;
const MERCURE_POLL_INTERVAL_MS = 25;

/**
 * Resolves with the first message (from index `since` on) that matches, as soon as it arrives.
 * On timeout the error lists what did arrive, which is usually enough to see what went wrong.
 */
export async function waitForMercureMessage(
  messages: TMessage[],
  predicate: (message: TMessage) => boolean,
  since = 0
): Promise<TMessage> {
  const deadline = Date.now() + MERCURE_WAIT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const found = messages.slice(since).find(predicate);
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, MERCURE_POLL_INTERVAL_MS));
  }
  const received = messages.slice(since).map((message) => message.type);
  throw new Error(`No matching Mercure message within ${MERCURE_WAIT_TIMEOUT_MS} ms; received: ${JSON.stringify(received)}`);
}

/** Waits until at least `count` matching messages have arrived and returns all of them. */
export async function waitForMercureMessages(
  messages: TMessage[],
  predicate: (message: TMessage) => boolean,
  count: number
): Promise<TMessage[]> {
  const deadline = Date.now() + MERCURE_WAIT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const found = messages.filter(predicate);
    if (found.length >= count) return found;
    await new Promise((resolve) => setTimeout(resolve, MERCURE_POLL_INTERVAL_MS));
  }
  const received = messages.map((message) => message.type);
  throw new Error(`Fewer than ${count} matching Mercure messages within ${MERCURE_WAIT_TIMEOUT_MS} ms; received: ${JSON.stringify(received)}`);
}
