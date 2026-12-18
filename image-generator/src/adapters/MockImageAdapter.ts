import type { IImageGenerator } from '../core/IImageGenerator';
import type { ImageResult, SearchOptions } from '../types/image';

const DEFAULT_WIDTH = '640';
const DEFAULT_HEIGHT = '480';

export class MockImageAdapter implements IImageGenerator {
  constructor(private readonly delayMs: number) {}

  async reportUses(): Promise<void> {}

  async generate(queries: string[], options: SearchOptions): Promise<ImageResult[][]> {
    if (this.delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    }

    return queries.map((query) => {
      const text = query.trim();
      if (text.length === 0) {
        return [];
      }
      const encodedText = encodeURIComponent(text);
      return [
        `https://mockimage.tw/photo/${DEFAULT_WIDTH}x${DEFAULT_HEIGHT}/282c34/61dafb/${encodedText}`,
        `https://mockimage.tw/photo/${DEFAULT_WIDTH}x${DEFAULT_HEIGHT}/cccccc/000000/${encodedText}`,
      ].map((url) => ({
        url,
        hotlink: true,
        authorName: 'Mock Author',
        authorUrl: 'https://mockimage.tw/',
        pageUrl: url,
        providerName: 'Mock',
        providerUrl: 'https://mockimage.tw/',
        license: null,
        description: text,
        useUrl: null,
      })).slice(0, options.perQuery);
    });
  }
}
