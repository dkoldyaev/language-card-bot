import { type PrismaClient, UserFeature } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type mockDeep, mockReset } from 'vitest-mock-extended';
import { prisma } from '../../prisma';
import {
  getFeatureFromCommandName,
  getUserFeatureFlags,
  setUserFeature,
  toUserFeatureFlags,
} from './user_features.service';

vi.mock('../../prisma');
const prismaMock = prisma as unknown as ReturnType<typeof mockDeep<PrismaClient>>;

describe('user features', () => {
  beforeEach(() => {
    mockReset(prismaMock);
  });

  it('treats a user without flag rows as having every feature off', async () => {
    prismaMock.userFeatureFlag.findMany.mockResolvedValue([]);

    await expect(getUserFeatureFlags(7)).resolves.toEqual({ multipleDictionaries: false, cardImages: false });
    expect(prismaMock.userFeatureFlag.findMany).toHaveBeenCalledWith({
      where: { userId: 7 },
      select: { feature: true, enabled: true },
    });
  });

  it('turns on only the features whose rows are enabled', () => {
    expect(
      toUserFeatureFlags([
        { feature: UserFeature.CARD_IMAGES, enabled: true },
        { feature: UserFeature.MULTIPLE_DICTIONARIES, enabled: false },
      ])
    ).toEqual({ multipleDictionaries: false, cardImages: true });
  });

  it('upserts a flag so enabling twice is idempotent', async () => {
    await setUserFeature(7, UserFeature.CARD_IMAGES, true);

    expect(prismaMock.userFeatureFlag.upsert).toHaveBeenCalledWith({
      where: { userId_feature: { userId: 7, feature: UserFeature.CARD_IMAGES } },
      create: { userId: 7, feature: UserFeature.CARD_IMAGES, enabled: true },
      update: { enabled: true },
    });
  });

  it('maps CLI names to features and rejects unknown names', () => {
    expect(getFeatureFromCommandName('card-images')).toBe(UserFeature.CARD_IMAGES);
    expect(getFeatureFromCommandName('multiple-dictionaries')).toBe(UserFeature.MULTIPLE_DICTIONARIES);
    expect(getFeatureFromCommandName('toString')).toBeNull();
    expect(getFeatureFromCommandName('nope')).toBeNull();
  });
});
