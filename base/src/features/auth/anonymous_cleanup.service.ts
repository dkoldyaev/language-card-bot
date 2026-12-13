import { prisma } from '../../prisma';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Anonymous users who have not opened the app for `inactiveDays` can never come back
 * (their year-long token is renewed on every visit), so their data is dead weight.
 * Registered users are never touched. Deleting a user cascades to all of their data.
 */
export async function findAbandonedAnonymousUsers(inactiveDays: number, now = new Date()) {
  if (!Number.isInteger(inactiveDays) || inactiveDays < 1) {
    throw new Error('inactiveDays must be a positive whole number');
  }
  const cutoff = new Date(now.getTime() - inactiveDays * DAY_MS);
  return prisma.user.findMany({
    where: {
      lastSeenAt: { lt: cutoff },
      accounts: { some: { provider: 'anonymous' }, every: { provider: 'anonymous' } },
    },
    select: { id: true, lastSeenAt: true },
  });
}

export async function deleteAbandonedAnonymousUsers(inactiveDays: number, now = new Date()): Promise<number> {
  const users = await findAbandonedAnonymousUsers(inactiveDays, now);
  if (users.length === 0) return 0;
  const { count } = await prisma.user.deleteMany({ where: { id: { in: users.map((user) => user.id) } } });
  return count;
}
