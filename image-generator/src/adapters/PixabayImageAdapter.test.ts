import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PixabayImageAdapter } from './PixabayImageAdapter';

describe('PixabayImageAdapter', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('fetches photos from Pixabay API and returns webformatURL', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        hits: [
          {
            pageURL: 'https://pixabay.com/photos/mountain-123/',
            user: 'pixel2013',
            user_id: 2364555,
            tags: 'mountain, snow, peak',
            webformatURL: 'https://pixabay.com/get/test-webformat.jpg',
            largeImageURL: 'https://pixabay.com/get/test-large.jpg',
          },
        ],
      }),
    } as unknown as Response);

    const adapter = new PixabayImageAdapter('test_pixabay_api_key', 5000);
    const result = await adapter.generate(['mountain snow'], { perQuery: 3 });

    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(result).toEqual([
      [
        {
          url: 'https://pixabay.com/get/test-webformat.jpg',
          // Pixabay forbids permanent hotlinking
          hotlink: false,
          authorName: 'pixel2013',
          authorUrl: 'https://pixabay.com/users/pixel2013-2364555/',
          pageUrl: 'https://pixabay.com/photos/mountain-123/',
          providerName: 'Pixabay',
          providerUrl: 'https://pixabay.com/',
          license: null,
          description: 'mountain, snow, peak',
          useUrl: null,
        },
      ],
    ]);
  });

  it('describes a photo by its first 8 tags, the main subject; later ones are noise', async () => {
    const tags = 'car, jack, tire, wheel, repair, garage, tool, lift, spring, flowers, jack-in-the-box';
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        hits: [{ pageURL: 'https://pixabay.com/photos/car-1/', user: 'u', user_id: 1, tags, webformatURL: 'https://pixabay.com/get/a.jpg' }],
      }),
    } as unknown as Response);

    const adapter = new PixabayImageAdapter('test_pixabay_api_key', 5000);
    const [[photo]] = await adapter.generate(['car jack'], { perQuery: 3 });

    expect(photo.description).toBe('car, jack, tire, wheel, repair, garage, tool, lift');
  });

  it('returns empty string if Pixabay returns no hits without fallback', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ hits: [] }),
    } as unknown as Response);

    const adapter = new PixabayImageAdapter('test_pixabay_api_key', 5000);
    const result = await adapter.generate(['nonexistentquery'], { perQuery: 3 });

    expect(result).toEqual([[]]);
  });

  it('returns empty string without querying API if keywords are empty', async () => {
    const fetchSpy = vi.fn();
    global.fetch = fetchSpy;

    const adapter = new PixabayImageAdapter('test_pixabay_api_key', 5000);
    const result = await adapter.generate(['  '], { perQuery: 3 });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result).toEqual([[]]);
  });
});
