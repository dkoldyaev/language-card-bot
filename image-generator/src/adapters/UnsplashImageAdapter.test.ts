import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UnsplashImageAdapter } from './UnsplashImageAdapter';

describe('UnsplashImageAdapter', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('returns the hotlinked regular URL with a referral credit and its use URL, without reporting a use yet', async () => {
    global.fetch = vi.fn().mockImplementation(async (url: string) => {
      if (url.startsWith('https://api.unsplash.com/search/photos')) {
        return {
          ok: true,
          json: async () => ({
            results: [
              {
                alt_description: 'red apple on a table',
                description: null,
                urls: {
                  regular: 'https://images.unsplash.com/photo-test?ixid=abc&w=1080',
                  small: 'https://images.unsplash.com/photo-test-small',
                },
                links: {
                  html: 'https://unsplash.com/photos/red-apple-xyz',
                  download_location: 'https://api.unsplash.com/photos/xyz/download?ixid=abc',
                },
                user: { name: 'Annie Spratt', links: { html: 'https://unsplash.com/@anniespratt' } },
              },
            ],
          }),
        } as unknown as Response;
      }
      return { ok: true } as unknown as Response;
    });

    const adapter = new UnsplashImageAdapter('test_unsplash_access_key', 'language_cards', 5000);
    const result = await adapter.generate(['car part air filter'], { perQuery: 3 });

    expect(result).toEqual([
      [
        {
          url: 'https://images.unsplash.com/photo-test?ixid=abc&w=1080',
          hotlink: true,
          authorName: 'Annie Spratt',
          authorUrl: 'https://unsplash.com/@anniespratt?utm_source=language_cards&utm_medium=referral',
          pageUrl: 'https://unsplash.com/photos/red-apple-xyz?utm_source=language_cards&utm_medium=referral',
          providerName: 'Unsplash',
          providerUrl: 'https://unsplash.com/?utm_source=language_cards&utm_medium=referral',
          license: null,
          description: 'red apple on a table',
          useUrl: 'https://api.unsplash.com/photos/xyz/download?ixid=abc',
        },
      ],
    ]);
    // Only photos put on a card count as a use
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('reports the use of a photo put on a card to its download location', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: true } as unknown as Response);

    const adapter = new UnsplashImageAdapter('test_unsplash_access_key', 'language_cards', 5000);
    await adapter.reportUses(['https://api.unsplash.com/photos/xyz/download?ixid=abc']);

    expect(global.fetch).toHaveBeenCalledWith('https://api.unsplash.com/photos/xyz/download?ixid=abc', {
      headers: { Authorization: 'Client-ID test_unsplash_access_key', 'Accept-Version': 'v1' },
      signal: expect.any(AbortSignal),
    });
  });

  it('does not fail when reporting a use fails', async () => {
    global.fetch = vi.fn().mockRejectedValue(new Error('network down'));
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const adapter = new UnsplashImageAdapter('test_unsplash_access_key', 'language_cards', 5000);
    await expect(adapter.reportUses(['https://api.unsplash.com/photos/xyz/download'])).resolves.toBeUndefined();
  });

  it('returns empty string if Unsplash returns no results without fallback', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ results: [] }),
    } as unknown as Response);

    const adapter = new UnsplashImageAdapter('test_unsplash_access_key', 'language_cards', 5000);
    const result = await adapter.generate(['nonexistentkeyword123'], { perQuery: 3 });

    expect(result).toEqual([[]]);
  });

  it('returns empty string without querying API if keywords are empty', async () => {
    const fetchSpy = vi.fn();
    global.fetch = fetchSpy;

    const adapter = new UnsplashImageAdapter('test_unsplash_access_key', 'language_cards', 5000);
    const result = await adapter.generate(['   '], { perQuery: 3 });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result).toEqual([[]]);
  });

  it('throws an error if Unsplash API returns non-ok response', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      text: async () => 'Unauthorized',
    } as unknown as Response);

    const adapter = new UnsplashImageAdapter('test_unsplash_access_key', 'language_cards', 5000);
    await expect(adapter.generate(['cat'], { perQuery: 3 })).rejects.toThrow('Unsplash API error (401)');
  });
});
