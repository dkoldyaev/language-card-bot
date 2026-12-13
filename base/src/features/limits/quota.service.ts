import { redisClient } from '../../core/cache';
import { env } from '../../core/env';
import { prisma } from '../../prisma';

const DAY_SECONDS = 24 * 60 * 60;
const HOUR_SECONDS = 60 * 60;

/**
 * Atomically takes up to `amount` units from a fixed-window counter.
 * Returns how many units were granted (0..amount); the rest are given back.
 */
export async function consumeQuota(key: string, amount: number, limit: number, windowSeconds: number): Promise<number> {
  if (amount <= 0) return 0;
  const used = await redisClient.incrby(key, amount);
  if (used === amount) {
    await redisClient.expire(key, windowSeconds);
  }
  const overflow = Math.max(0, used - limit);
  const granted = Math.max(0, amount - overflow);
  if (granted < amount) {
    await redisClient.decrby(key, amount - granted);
  }
  return granted;
}

export async function isAnonymousUser(userId: number): Promise<boolean> {
  const account = await prisma.account.findFirst({ where: { userId, provider: 'anonymous' }, select: { id: true } });
  return account !== null;
}

const utcDay = (now: Date) => now.toISOString().slice(0, 10);
const wordQuotaKey = (userId: number, now: Date) => `quota:words:${userId}:${utcDay(now)}`;

export const anonymousDailyWordLimit = () => Number.parseInt(env.GUEST_AI_DAILY_LIMIT, 10);

/**
 * Every new word costs definer/translator (LLM) calls. Anonymous users can be created freely,
 * so their own words are capped per day; registered users are not. Preset words never come here.
 * Returns how many of the requested words may be added now.
 */
export async function reserveWordQuota(userId: number, requested: number, now = new Date()): Promise<number> {
  if (requested <= 0 || !(await isAnonymousUser(userId))) return requested;
  return consumeQuota(wordQuotaKey(userId, now), requested, anonymousDailyWordLimit(), DAY_SECONDS);
}

/** Gives back reserved words that were not created after all (e.g. a database error). */
export async function releaseWordQuota(userId: number, amount: number, now = new Date()): Promise<void> {
  if (amount <= 0 || !(await isAnonymousUser(userId))) return;
  await redisClient.decrby(wordQuotaKey(userId, now), amount);
}

export async function getWordQuota(userId: number, now = new Date()): Promise<{ limit: number; remaining: number } | null> {
  if (!(await isAnonymousUser(userId))) return null;
  const used = Number.parseInt((await redisClient.get(wordQuotaKey(userId, now))) ?? '0', 10);
  const limit = anonymousDailyWordLimit();
  return { limit, remaining: Math.max(0, limit - used) };
}

/** Anonymous sessions need no credentials, so their creation is capped per client IP. */
export async function allowAnonymousSession(ip: string, now = new Date()): Promise<boolean> {
  const hour = Math.floor(now.getTime() / (HOUR_SECONDS * 1000));
  const limit = Number.parseInt(env.ANONYMOUS_SESSIONS_PER_IP_HOURLY, 10);
  return (await consumeQuota(`quota:anonymous-sessions:${ip}:${hour}`, 1, limit, HOUR_SECONDS)) === 1;
}
