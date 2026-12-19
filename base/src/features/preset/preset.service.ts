import type { Preset } from '@prisma/client';
import { invalidateKeysByPattern, redisClient } from '../../core/cache';
import { prisma } from '../../prisma';
import { type LanguageCode, LanguageCodeSchema } from '../../types/language';
import { invalidateDashboardCache } from '../dashboard/dashboard.service';
import { type CardImage, CREDITED_IMAGE, toCardImage } from '../image/image.type';
import { getPresetAdapter } from './adapters';
import type { CreatePresetInput, PresetDto, UpdatePresetInput, WordDefinitionPresetBody } from './preset.type';

const PRESETS_CACHE_TTL_SECONDS = 3600;

type HttpError = Error & { statusCode: number };

function createHttpError(message: string, statusCode: number): HttpError {
  return Object.assign(new Error(message), { statusCode });
}

/** The pictures with these ids that may be shown (with their credit); ids without one are left out. */
export async function getPresetImages(ids: number[]): Promise<CardImage[]> {
  if (ids.length === 0) return [];
  const rows = await prisma.image.findMany({ where: { id: { in: ids }, ...CREDITED_IMAGE } });
  return rows.map(toCardImage).filter((image): image is CardImage => image !== null);
}

/** A body may only name pictures that exist and can be shown; otherwise the save is refused with 400. */
async function assertPresetImagesExist(body: WordDefinitionPresetBody): Promise<void> {
  const ids = [...new Set(body.flatMap((item) => item.definitions.flatMap((def) => def.images ?? [])))];
  const found = new Set((await getPresetImages(ids)).map((image) => image.id));
  const missing = ids.filter((id) => !found.has(id));
  if (missing.length > 0) {
    throw createHttpError(`Unknown picture id(s) in the preset body: ${missing.join(', ')}`, 400);
  }
}

export async function invalidatePresetsCache(): Promise<void> {
  await invalidateKeysByPattern('presets:*');
}

export function formatPreset(preset: Preset): PresetDto {
  return {
    id: preset.id,
    title: preset.title,
    description: preset.description ?? null,
    for_language: LanguageCodeSchema.parse(preset.forLanguage),
    forLanguage: LanguageCodeSchema.parse(preset.forLanguage),
    type: preset.type,
    body: preset.body,
    createdAt: preset.createdAt instanceof Date ? preset.createdAt.toISOString() : String(preset.createdAt),
    updatedAt: preset.updatedAt instanceof Date ? preset.updatedAt.toISOString() : String(preset.updatedAt),
  };
}

export async function listPresets(filters?: { forLanguage?: LanguageCode }): Promise<PresetDto[]> {
  const langKey = filters?.forLanguage ? filters.forLanguage.toLowerCase() : 'all';
  const cacheKey = `presets:list:${langKey}`;
  const cached = await redisClient.get(cacheKey);
  if (cached) {
    try {
      return JSON.parse(cached);
    } catch {
      // ignore parse error
    }
  }

  const where = filters?.forLanguage ? { forLanguage: filters.forLanguage.toLowerCase() } : undefined;
  const presets = await prisma.preset.findMany({
    where,
    orderBy: { createdAt: 'desc' },
  });

  const result = presets.map(formatPreset);
  await redisClient.set(cacheKey, JSON.stringify(result), 'EX', PRESETS_CACHE_TTL_SECONDS);
  return result;
}

export async function getPresetById(id: number): Promise<PresetDto | null> {
  const cacheKey = `presets:id:${id}`;
  const cached = await redisClient.get(cacheKey);
  if (cached) {
    try {
      return JSON.parse(cached);
    } catch {
      // ignore parse error
    }
  }

  const preset = await prisma.preset.findUnique({
    where: { id },
  });

  const result = preset ? formatPreset(preset) : null;
  if (result) {
    await redisClient.set(cacheKey, JSON.stringify(result), 'EX', PRESETS_CACHE_TTL_SECONDS);
  }
  return result;
}

export async function createPreset(data: CreatePresetInput): Promise<PresetDto> {
  const forLanguage = (data.for_language || data.forLanguage)?.toLowerCase();
  if (!forLanguage) {
    throw new Error('for_language or forLanguage is required');
  }
  await assertPresetImagesExist(data.body);
  const preset = await prisma.preset.create({
    data: {
      title: data.title,
      description: data.description ?? null,
      forLanguage,
      type: data.type,
      body: data.body,
    },
  });

  await invalidatePresetsCache();

  return formatPreset(preset);
}

export async function updatePreset(id: number, data: UpdatePresetInput): Promise<PresetDto> {
  const forLanguage = data.for_language || data.forLanguage ? (data.for_language || data.forLanguage)?.toLowerCase() : undefined;
  if (data.body !== undefined) {
    await assertPresetImagesExist(data.body);
  }

  const preset = await prisma.preset.update({
    where: { id },
    data: {
      ...(data.title && { title: data.title }),
      ...(data.description !== undefined && { description: data.description }),
      ...(forLanguage && { forLanguage }),
      ...(data.type && { type: data.type }),
      ...(data.body !== undefined && { body: data.body }),
    },
  });

  await invalidatePresetsCache();

  return formatPreset(preset);
}

export async function deletePreset(id: number): Promise<void> {
  await prisma.preset.delete({
    where: { id },
  });

  await invalidatePresetsCache();
}

export async function applyPreset(userId: number, username: string, dictionaryId: number, presetId: number) {
  const dictionary = await prisma.dictionary.findFirst({
    where: { id: dictionaryId, userId },
  });

  if (!dictionary) {
    throw createHttpError('Dictionary not found', 404);
  }

  const preset = await prisma.preset.findUnique({
    where: { id: presetId },
  });

  if (!preset) {
    throw createHttpError('Preset not found', 404);
  }

  if (preset.forLanguage !== dictionary.targetLanguage) {
    throw createHttpError(
      `Preset language (${preset.forLanguage}) does not match dictionary target language (${dictionary.targetLanguage})`,
      400
    );
  }

  const adapter = getPresetAdapter(preset.type);
  const result = await adapter.apply({
    userId,
    username,
    dictionaryId,
    preset,
  });

  await invalidateDashboardCache(userId, dictionaryId);

  return result;
}
