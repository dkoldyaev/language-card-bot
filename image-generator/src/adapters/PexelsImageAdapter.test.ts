import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PexelsImageAdapter } from './PexelsImageAdapter';

describe('PexelsImageAdapter', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('fetches photos from Pexels API and returns medium image URL', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        photos: [
          {
            url: 'https://www.pexels.com/photo/forest-123/',
            photographer: 'Daria',
            photographer_url: 'https://www.pexels.com/@daria',
            alt: 'Pine forest in fog',
            src: {
              medium: 'https://images.pexels.com/photos/123/medium.jpg',
              large: 'https://images.pexels.com/photos/123/large.jpg',
            },
          },
        ],
      }),
    } as unknown as Response);

    const adapter = new PexelsImageAdapter('test_pexels_api_key', 5000);
    const result = await adapter.generate(['forest trees'], { perQuery: 3 });

    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(result).toEqual([
      [
        {
          url: 'https://images.pexels.com/photos/123/medium.jpg',
          hotlink: true,
          authorName: 'Daria',
          authorUrl: 'https://www.pexels.com/@daria',
          pageUrl: 'https://www.pexels.com/photo/forest-123/',
          providerName: 'Pexels',
          providerUrl: 'https://www.pexels.com',
          license: null,
          description: 'Pine forest in fog',
          useUrl: null,
        },
      ],
    ]);
  });

  it('returns empty string if Pexels returns empty photos without fallback', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ photos: [] }),
    } as unknown as Response);

    const adapter = new PexelsImageAdapter('test_pexels_api_key', 5000);
    const result = await adapter.generate(['randomunknownxyz'], { perQuery: 3 });

    expect(result).toEqual([[]]);
  });

  it('returns empty string without querying API if keywords are empty', async () => {
    const fetchSpy = vi.fn();
    global.fetch = fetchSpy;

    const adapter = new PexelsImageAdapter('test_pexels_api_key', 5000);
    const result = await adapter.generate(['    '], { perQuery: 3 });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result).toEqual([[]]);
  });

  it('throws an error if Pexels API returns non-ok response', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      text: async () => 'Forbidden',
    } as unknown as Response);

    const adapter = new PexelsImageAdapter('test_pexels_api_key', 5000);
    await expect(adapter.generate(['ocean'], { perQuery: 3 })).rejects.toThrow('Pexels API error (403)');
  });
});
