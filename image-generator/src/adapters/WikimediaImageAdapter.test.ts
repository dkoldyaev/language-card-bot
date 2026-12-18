import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WikimediaImageAdapter } from './WikimediaImageAdapter';

describe('WikimediaImageAdapter', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('fetches images from Wikimedia Commons and returns thumburl', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        query: {
          pages: {
            '12345': {
              title: 'File:Cat in snow.jpg',
              imageinfo: [
                {
                  thumburl: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/test.jpg',
                  url: 'https://upload.wikimedia.org/wikipedia/commons/test.jpg',
                  mime: 'image/jpeg',
                  descriptionurl: 'https://commons.wikimedia.org/wiki/File:Test.jpg',
                  extmetadata: {
                    Artist: { value: '<a href="//commons.wikimedia.org/wiki/User:Jane" title="User:Jane">Jane &amp; Co</a>' },
                    LicenseShortName: { value: 'CC BY-SA 4.0' },
                    ImageDescription: { value: '<p>A <b>cat</b> walking in snow</p>' },
                  },
                },
              ],
            },
          },
        },
      }),
    } as unknown as Response);

    const adapter = new WikimediaImageAdapter('test_wikimedia_user_agent', 5000);
    const result = await adapter.generate(['cat snow'], { perQuery: 3 });

    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(result).toEqual([
      [
        {
          url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/test.jpg',
          // upload.wikimedia.org answers repeated hotlinks with 429
          hotlink: false,
          authorName: 'Jane & Co',
          authorUrl: 'https://commons.wikimedia.org/wiki/User:Jane',
          pageUrl: 'https://commons.wikimedia.org/wiki/File:Test.jpg',
          providerName: 'Wikimedia Commons',
          providerUrl: 'https://commons.wikimedia.org/',
          license: 'CC BY-SA 4.0',
          description: 'Cat in snow. A cat walking in snow',
          useUrl: null,
        },
      ],
    ]);
  });

  it('skips audio/video files and returns the first valid image', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        query: {
          pages: {
            '101': {
              imageinfo: [
                {
                  url: 'https://upload.wikimedia.org/wikipedia/commons/audio.ogg',
                  mime: 'audio/ogg',
                },
              ],
            },
            '102': {
              imageinfo: [
                {
                  url: 'https://upload.wikimedia.org/wikipedia/commons/video.mp4',
                  mime: 'video/mp4',
                },
              ],
            },
            '103': {
              imageinfo: [
                {
                  url: 'https://upload.wikimedia.org/wikipedia/commons/image.jpg',
                  thumburl: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/image.jpg',
                  mime: 'image/jpeg',
                  descriptionurl: 'https://commons.wikimedia.org/wiki/File:Image.jpg',
                  extmetadata: { Artist: { value: 'Unknown photographer' } },
                },
              ],
            },
          },
        },
      }),
    } as unknown as Response);

    const adapter = new WikimediaImageAdapter('test_wikimedia_user_agent', 5000);
    const result = await adapter.generate(['pronunciation sound'], { perQuery: 3 });

    expect(result[0].map((image) => image.url)).toEqual(['https://thumb.wikimedia.org/wikipedia/commons/thumb/image.jpg']);
    expect(result[0][0]).toMatchObject({ authorName: 'Unknown photographer', authorUrl: null, license: null });
  });

  it('returns empty string if no valid images are found', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        query: {
          pages: {
            '101': {
              imageinfo: [
                {
                  url: 'https://upload.wikimedia.org/wikipedia/commons/audio.ogg',
                  mime: 'audio/ogg',
                },
              ],
            },
          },
        },
      }),
    } as unknown as Response);

    const adapter = new WikimediaImageAdapter('test_wikimedia_user_agent', 5000);
    const result = await adapter.generate(['pronunciation'], { perQuery: 3 });

    expect(result).toEqual([[]]);
  });

  it('returns empty string if Wikimedia Commons returns no pages without fallback', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ query: { pages: {} } }),
    } as unknown as Response);

    const adapter = new WikimediaImageAdapter('test_wikimedia_user_agent', 5000);
    const result = await adapter.generate(['qwertyunknown'], { perQuery: 3 });

    expect(result).toEqual([
      []
    ]);
  });

  it('returns empty string without querying API if keywords are empty', async () => {
    const fetchSpy = vi.fn();
    global.fetch = fetchSpy;

    const adapter = new WikimediaImageAdapter('test_wikimedia_user_agent', 5000);
    const result = await adapter.generate(['   '], { perQuery: 3 });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result).toEqual([[]]);
  });

  it('skips files without an author to credit', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        query: {
          pages: {
            '1': {
              imageinfo: [
                {
                  url: 'https://upload.wikimedia.org/wikipedia/commons/anon.jpg',
                  mime: 'image/jpeg',
                  descriptionurl: 'https://commons.wikimedia.org/wiki/File:Anon.jpg',
                },
              ],
            },
          },
        },
      }),
    } as unknown as Response);

    const adapter = new WikimediaImageAdapter('test_wikimedia_user_agent', 5000);
    expect(await adapter.generate(['anon'], { perQuery: 3 })).toEqual([[]]);
  });

  it('throws when Commons reports an error with HTTP 200, so the job is retried', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ error: { code: 'cirrussearch-too-busy-error', info: 'Search is currently too busy.' } }),
    } as unknown as Response);

    const adapter = new WikimediaImageAdapter('test_wikimedia_user_agent', 5000);
    await expect(adapter.generate(['cat'], { perQuery: 3 })).rejects.toThrow('Wikimedia Commons API error (cirrussearch-too-busy-error)');
  });
});
