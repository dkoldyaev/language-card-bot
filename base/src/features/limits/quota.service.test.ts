import type { PrismaClient } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type mockDeep, mockReset } from 'vitest-mock-extended';
import { redisClient } from '../../core/cache';
import { env } from '../../core/env';
import { prisma } from '../../prisma';
import {
  allowAnonymousSession,
  consumeQuota,
  getWordQuota,
  releaseWordQuota,
  reserveWordQuota,
} from './quota.service';

vi.mock('../../prisma');
const prismaMock = prisma as unknown as ReturnType<typeof mockDeep<PrismaClient>>;

// A tiny in-memory stand-in for the Redis counter commands the service uses.
const counters = new Map<string, number>();
vi.mock('../../core/cache', () => ({
  redisClient: {
    incrby: vi.fn(async (key: string, n: number) => {
      const next = (counters.get(key) ?? 0) + n;
      counters.set(key, next);
      return next;
    }),
    decrby: vi.fn(async (key: string, n: number) => {
      const next = (counters.get(key) ?? 0) - n;
      counters.set(key, next);
      return next;
    }),
    expire: vi.fn(async () => 1),
    get: vi.fn(async (key: string) => (counters.has(key) ? String(counters.get(key)) : null)),
  },
}));

const anonymous = () => prismaMock.account.findFirst.mockResolvedValue({ id: 1 } as never);
const registered = () => prismaMock.account.findFirst.mockResolvedValue(null);
const NOW = new Date('2026-12-13T10:00:00Z');
const LIMIT = Number.parseInt(env.GUEST_AI_DAILY_LIMIT, 10);

describe('quota service', () => {
  beforeEach(() => {
    counters.clear();
    mockReset(prismaMock);
    vi.mocked(redisClient.expire).mockClear();
  });

  describe('consumeQuota', () => {
    it('grants everything under the limit and starts the window on first use', async () => {
      await expect(consumeQuota('k', 3, 5, 60)).resolves.toBe(3);
      expect(redisClient.expire).toHaveBeenCalledWith('k', 60);
    });

    it('grants only what is left and gives back the overflow', async () => {
      await consumeQuota('k', 4, 5, 60);
      await expect(consumeQuota('k', 3, 5, 60)).resolves.toBe(1);
      expect(counters.get('k')).toBe(5);
      await expect(consumeQuota('k', 1, 5, 60)).resolves.toBe(0);
      expect(counters.get('k')).toBe(5);
    });
  });

  describe('word quota', () => {
    it('does not limit registered users', async () => {
      registered();
      await expect(reserveWordQuota(1, 500, NOW)).resolves.toBe(500);
      await expect(getWordQuota(1, NOW)).resolves.toBeNull();
      expect(counters.size).toBe(0);
    });

    it('caps anonymous users per UTC day', async () => {
      anonymous();
      await expect(reserveWordQuota(1, LIMIT + 5, NOW)).resolves.toBe(LIMIT);
      await expect(reserveWordQuota(1, 1, NOW)).resolves.toBe(0);
      await expect(getWordQuota(1, NOW)).resolves.toEqual({ limit: LIMIT, remaining: 0 });

      const tomorrow = new Date('2026-12-14T00:00:01Z');
      await expect(reserveWordQuota(1, 1, tomorrow)).resolves.toBe(1);
    });

    it('returns released words to the quota', async () => {
      anonymous();
      await reserveWordQuota(1, 2, NOW);
      await releaseWordQuota(1, 2, NOW);
      await expect(getWordQuota(1, NOW)).resolves.toEqual({ limit: LIMIT, remaining: LIMIT });
    });
  });

  it('limits anonymous sessions per IP and hour', async () => {
    const limit = Number.parseInt(env.ANONYMOUS_SESSIONS_PER_IP_HOURLY, 10);
    for (let i = 0; i < limit; i++) {
      await expect(allowAnonymousSession('10.0.0.1', NOW)).resolves.toBe(true);
    }
    await expect(allowAnonymousSession('10.0.0.1', NOW)).resolves.toBe(false);
    await expect(allowAnonymousSession('10.0.0.2', NOW)).resolves.toBe(true);
  });
});
