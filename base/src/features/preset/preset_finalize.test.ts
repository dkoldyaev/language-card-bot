import type { PrismaClient } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type mockDeep, mockReset } from 'vitest-mock-extended';
import { prisma } from '../../prisma';
import { EmptyPresetError, finalizePreset } from './preset_generator.service';

vi.mock('../../prisma');
vi.mock('./preset.service', () => ({ invalidatePresetsCache: vi.fn(), formatPreset: (preset: unknown) => preset }));

const prismaMock = prisma as unknown as ReturnType<typeof mockDeep<PrismaClient>>;

const baseOptions = {
  language: 'en' as const,
  existingBodyList: [],
  targetLanguages: [],
  translator: { app: 'mock' } as const,
  levels: ['A1'],
  theme: 'food',
  title: undefined,
  description: undefined,
  images: null,
  log: () => {},
};

describe('finalizePreset', () => {
  beforeEach(() => {
    mockReset(prismaMock);
  });

  it('refuses to save a new preset when no words were collected', async () => {
    await expect(finalizePreset({ ...baseOptions, presetId: undefined, collectedItems: [] })).rejects.toBeInstanceOf(EmptyPresetError);

    expect(prismaMock.preset.create).not.toHaveBeenCalled();
    expect(prismaMock.preset.update).not.toHaveBeenCalled();
  });

  it('leaves an existing preset unchanged when the run added no words', async () => {
    const existing = [{ word: 'apple', definitions: [{ text: 'a fruit', translations: {} }] }];

    await expect(
      finalizePreset({ ...baseOptions, presetId: 7, existingBodyList: existing, collectedItems: [] }),
    ).rejects.toThrow('No new words were collected for preset #7');

    expect(prismaMock.preset.update).not.toHaveBeenCalled();
  });

  it('saves a preset with the words that were collected', async () => {
    const words = [{ word: 'apple', definitions: [{ text: 'a round fruit', translations: {} }] }];
    prismaMock.preset.create.mockResolvedValue({ id: 1 } as never);

    await finalizePreset({ ...baseOptions, presetId: undefined, collectedItems: words });

    expect(prismaMock.preset.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ forLanguage: 'en', body: words, title: 'Preset EN - food (A1) - 1 words' }),
    });
  });
});
