import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../../core/env';
import { prisma } from '../../prisma';
import { attachFoundImages, fetchImagesFromGenerator, reportImageUses, searchCandidates } from './image.service';
import type { GeneratedImage } from './image.type';
import type { FoundImage } from './image_query.service';

function generated(url: string, overrides: Partial<GeneratedImage> = {}): GeneratedImage {
  return {
    url,
    hotlink: true,
    authorName: 'Annie Spratt',
    authorUrl: 'https://unsplash.com/@anniespratt?utm_source=language_cards&utm_medium=referral',
    pageUrl: `${url}/page`,
    providerName: 'Unsplash',
    providerUrl: 'https://unsplash.com/?utm_source=language_cards&utm_medium=referral',
    license: null,
    description: 'car, air filter, engine',
    useUrl: null,
    ...overrides,
  };
}

function found(url: string, query: string, overrides: Partial<GeneratedImage> = {}): FoundImage {
  return { ...generated(url, overrides), query };
}

/** A saved row, credited unless told otherwise. */
function row(id: number, url: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    url,
    source: 'unsplash',
    text: 'auto car',
    hosted: false,
    authorName: 'Annie Spratt',
    authorUrl: null,
    pageUrl: `${url}/page`,
    providerName: 'Unsplash',
    providerUrl: 'https://unsplash.com/',
    license: null,
    ...extra,
  };
}

describe('Image Feature Service', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  describe('fetchImagesFromGenerator', () => {
    it('calls image-generator service and returns credited images', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => [[generated('https://images.site.com/photo-1.jpg')]],
      } as unknown as Response);

      const images = await fetchImagesFromGenerator(['car air filter'], { provider: 'pixabay', perQuery: 10 });

      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(JSON.parse(String(vi.mocked(global.fetch).mock.calls[0][1]?.body))).toEqual({
        queries: ['car air filter'],
        provider: 'pixabay',
        perQuery: 10,
      });
      expect(images).toEqual([[generated('https://images.site.com/photo-1.jpg')]]);
    });

    it('rejects an image without the credit its provider requires', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => [['https://images.site.com/photo-1.jpg']],
      } as unknown as Response);

      await expect(fetchImagesFromGenerator(['car'], { provider: 'pixabay', perQuery: 10 })).rejects.toThrow();
    });

    it('throws error when image-generator returns non-ok status', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
        text: async () => 'Service Unavailable',
      } as unknown as Response);

      await expect(fetchImagesFromGenerator(['car'], { provider: 'pixabay', perQuery: 10 })).rejects.toThrow('Image Generator API error (503)');
    });

    it('gives up on an image-generator that does not answer in time', async () => {
      global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => [] } as unknown as Response);

      await fetchImagesFromGenerator(['car'], { provider: 'pixabay', perQuery: 10 });

      expect(global.fetch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ signal: expect.any(AbortSignal) }));
    });
  });

  describe('searchCandidates', () => {
    it('makes all searches in one call and returns each photo once, with the search that found it', async () => {
      const river = generated('https://images.site.com/river.jpg');
      const shore = generated('https://images.site.com/shore.jpg');
      global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => [[river], [river, shore]] } as unknown as Response);

      const candidates = await searchCandidates(['river bank', 'river shore'], { provider: 'pixabay', perQuery: 10 });

      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(candidates).toEqual([
        { ...river, query: 'river bank' },
        { ...shore, query: 'river shore' },
      ]);
    });
  });

  describe('attachFoundImages', () => {
    it('upserts a hotlinked image by its page with its credit and attaches it to the definition', async () => {
      const photo = found('https://images.site.com/photo-1.jpg', 'Auto Car');
      const upsertSpy = vi
        .spyOn(prisma.image, 'upsert')
        .mockResolvedValue(row(1, photo.url, { pageUrl: photo.pageUrl }) as never);

      const result = await attachFoundImages(10, [photo], 'unsplash');

      expect(result).toHaveLength(1);
      expect(result[0]).toMatchObject({ id: 1, url: photo.url, hosted: false, authorName: 'Annie Spratt' });
      expect(upsertSpy).toHaveBeenCalledWith({
        where: { pageUrl: photo.pageUrl },
        update: {
          definitions: {
            connect: { id: 10 },
          },
        },
        create: {
          url: photo.url,
          source: 'unsplash',
          text: 'auto car',
          hosted: false,
          authorName: photo.authorName,
          authorUrl: photo.authorUrl,
          pageUrl: photo.pageUrl,
          providerName: photo.providerName,
          providerUrl: photo.providerUrl,
          license: null,
          file: undefined,
          definitions: {
            connect: { id: 10 },
          },
        },
      });
    });

    it('copies a picture that may not be hotlinked (Pixabay) and saves it as hosted', async () => {
      const photo = found('https://pixabay.com/get/abc_640.jpg', 'apple', {
        hotlink: false,
        providerName: 'Pixabay',
        pageUrl: 'https://pixabay.com/photos/apple-1/',
      });
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'image/jpeg' }),
        arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
      } as unknown as Response);
      const upsertSpy = vi
        .spyOn(prisma.image, 'upsert')
        .mockResolvedValue(row(7, photo.url, { hosted: true, providerName: 'Pixabay' }) as never);

      const result = await attachFoundImages(10, [photo], 'pixabay');

      expect(global.fetch).toHaveBeenCalledWith(photo.url, { signal: expect.any(AbortSignal) });
      expect(upsertSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            hosted: true,
            // A Buffer: Prisma walks a plain Uint8Array key by key, blocking the process
            file: { create: { data: Buffer.from([1, 2, 3]), contentType: 'image/jpeg' } },
          }),
        })
      );
      expect(result[0]).toMatchObject({ id: 7, hosted: true });
    });

    it('drops a picture that may not be hotlinked when it cannot be copied', async () => {
      const photo = found('https://pixabay.com/get/expired_640.jpg', 'apple', { hotlink: false });
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        headers: new Headers({ 'content-type': 'text/html' }),
      } as unknown as Response);
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const upsertSpy = vi.spyOn(prisma.image, 'upsert');

      const result = await attachFoundImages(10, [photo], 'pixabay');

      expect(result).toEqual([]);
      expect(upsertSpy).not.toHaveBeenCalled();
    });
  });

  describe('reportImageUses', () => {
    it('reports the kept photos of a bank that counts uses', async () => {
      global.fetch = vi.fn().mockResolvedValue({ ok: true, status: 204 } as unknown as Response);
      const useUrl = 'https://api.unsplash.com/photos/abc/download?ixid=1';

      await reportImageUses('unsplash', [
        found('https://images.site.com/a.jpg', 'river bank', { useUrl }),
        found('https://images.site.com/b.jpg', 'river bank'),
      ]);

      expect(global.fetch).toHaveBeenCalledWith(
        `${env.IMAGE_GENERATOR_API_URL}/uses`,
        expect.objectContaining({ method: 'POST', body: JSON.stringify({ provider: 'unsplash', useUrls: [useUrl] }) })
      );
    });

    it('sends nothing for photos without use URLs', async () => {
      global.fetch = vi.fn();

      await reportImageUses('pixabay', [found('https://images.site.com/a.jpg', 'apple')]);

      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('only logs a failed report: the card keeps its picture', async () => {
      global.fetch = vi.fn().mockRejectedValue(new Error('timeout'));
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});

      await expect(
        reportImageUses('unsplash', [found('https://images.site.com/a.jpg', 'x', { useUrl: 'https://api.unsplash.com/d' })])
      ).resolves.toBeUndefined();
      expect(log).toHaveBeenCalled();
    });
  });
});
