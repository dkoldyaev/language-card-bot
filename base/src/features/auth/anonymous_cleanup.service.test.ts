import type { PrismaClient, User } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type mockDeep, mockReset } from 'vitest-mock-extended';
import { prisma } from '../../prisma';
import { deleteAbandonedAnonymousUsers, findAbandonedAnonymousUsers } from './anonymous_cleanup.service';

vi.mock('../../prisma');
const prismaMock = prisma as unknown as ReturnType<typeof mockDeep<PrismaClient>>;
const NOW = new Date('2026-12-13T00:00:00Z');

describe('anonymous cleanup', () => {
  beforeEach(() => {
    mockReset(prismaMock);
  });

  it('selects only purely anonymous users inactive for longer than the cutoff', async () => {
    prismaMock.user.findMany.mockResolvedValue([]);

    await findAbandonedAnonymousUsers(90, NOW);

    expect(prismaMock.user.findMany).toHaveBeenCalledWith({
      where: {
        lastSeenAt: { lt: new Date('2026-09-14T00:00:00Z') },
        // `every` keeps anyone with a real sign-in method safe, whatever other rows they have.
        accounts: { some: { provider: 'anonymous' }, every: { provider: 'anonymous' } },
      },
      select: { id: true, lastSeenAt: true },
    });
  });

  it('deletes the users it found and reports how many', async () => {
    prismaMock.user.findMany.mockResolvedValue([{ id: 3 }, { id: 4 }] as User[]);
    prismaMock.user.deleteMany.mockResolvedValue({ count: 2 });

    await expect(deleteAbandonedAnonymousUsers(90, NOW)).resolves.toBe(2);
    expect(prismaMock.user.deleteMany).toHaveBeenCalledWith({ where: { id: { in: [3, 4] } } });
  });

  it('deletes nothing when nobody qualifies', async () => {
    prismaMock.user.findMany.mockResolvedValue([]);

    await expect(deleteAbandonedAnonymousUsers(90, NOW)).resolves.toBe(0);
    expect(prismaMock.user.deleteMany).not.toHaveBeenCalled();
  });

  it.each([0, -1, 1.5, Number.NaN])('refuses an unsafe cutoff of %s days', async (days) => {
    await expect(findAbandonedAnonymousUsers(days, NOW)).rejects.toThrow('positive whole number');
    expect(prismaMock.user.findMany).not.toHaveBeenCalled();
  });
});
