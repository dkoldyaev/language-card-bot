import { UserFeature } from '@prisma/client';
import { prisma } from '../../prisma';

/** CLI names for each feature, e.g. `npm run users:feature-enable 5 card-images`. */
export const featureCommandNames = {
  'multiple-dictionaries': UserFeature.MULTIPLE_DICTIONARIES,
  'card-images': UserFeature.CARD_IMAGES,
} as const satisfies Record<string, UserFeature>;

export type FeatureCommandName = keyof typeof featureCommandNames;

export interface UserFeatureFlags {
  multipleDictionaries: boolean;
  cardImages: boolean;
}

export class FeatureDisabledError extends Error {
  constructor(feature: UserFeature) {
    super(`Feature ${feature} is disabled for this user`);
    this.name = 'FeatureDisabledError';
  }
}

export function toUserFeatureFlags(flags: Array<{ feature: UserFeature; enabled: boolean }>): UserFeatureFlags {
  const isOn = (feature: UserFeature) => flags.some((flag) => flag.feature === feature && flag.enabled);
  return {
    multipleDictionaries: isOn(UserFeature.MULTIPLE_DICTIONARIES),
    cardImages: isOn(UserFeature.CARD_IMAGES),
  };
}

export async function getUserFeatureFlags(userId: number): Promise<UserFeatureFlags> {
  const flags = await prisma.userFeatureFlag.findMany({
    where: { userId },
    select: { feature: true, enabled: true },
  });
  return toUserFeatureFlags(flags);
}

export async function setUserFeature(userId: number, feature: UserFeature, enabled: boolean): Promise<void> {
  await prisma.userFeatureFlag.upsert({
    where: { userId_feature: { userId, feature } },
    create: { userId, feature, enabled },
    update: { enabled },
  });
}

export function getFeatureFromCommandName(name: string): UserFeature | null {
  return Object.hasOwn(featureCommandNames, name) ? featureCommandNames[name as FeatureCommandName] : null;
}

export interface CardImage {
  id: number;
  url: string;
  source: string;
}

/** Card images are only sent to users who have the CARD_IMAGES feature. */
export function toCardImages(
  images: ReadonlyArray<CardImage> | null | undefined,
  features: Pick<UserFeatureFlags, 'cardImages'>
): CardImage[] {
  if (!features.cardImages || !images) return [];
  return images.map((img) => ({ id: img.id, url: img.url, source: img.source }));
}
