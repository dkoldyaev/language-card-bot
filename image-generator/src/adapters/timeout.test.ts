import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IImageGenerator } from '../core/IImageGenerator';
import { PexelsImageAdapter } from './PexelsImageAdapter';
import { PixabayImageAdapter } from './PixabayImageAdapter';
import { UnsplashImageAdapter } from './UnsplashImageAdapter';
import { WikimediaImageAdapter } from './WikimediaImageAdapter';

const adapters: Array<[string, (timeoutMs: number) => IImageGenerator]> = [
  ['Unsplash', (ms) => new UnsplashImageAdapter('key', 'language_cards', ms)],
  ['Pexels', (ms) => new PexelsImageAdapter('key', ms)],
  ['Pixabay', (ms) => new PixabayImageAdapter('key', ms)],
  ['Wikimedia', (ms) => new WikimediaImageAdapter('agent', ms)],
];

describe('image bank timeout', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it.each(adapters)('%s gives up on a bank that does not answer in time', async (_name, make) => {
    // A bank that never answers: the request ends only when its signal aborts
    global.fetch = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
        })
    ) as typeof fetch;

    await expect(make(20).generate(['river bank'], { perQuery: 3 })).rejects.toThrow(/timeout|aborted/i);
  });
});
