import type { IImageGenerator } from '../core/IImageGenerator';

const DEFAULT_WIDTH = '640';
const DEFAULT_HEIGHT = '480';

export class MockImageAdapter implements IImageGenerator {
  constructor(private readonly delayMs: number) {}

  async generate(keywordGroups: string[][]): Promise<string[][]> {
    if (this.delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    }

    return keywordGroups.map((keywords) => {
      const text = keywords.map((k) => k.trim()).filter((k) => k.length > 0).join(' ');
      if (text.length === 0) {
        return [];
      }
      const encodedText = encodeURIComponent(text);
      return [
        `https://mockimage.tw/photo/${DEFAULT_WIDTH}x${DEFAULT_HEIGHT}/282c34/61dafb/${encodedText}`,
        `https://mockimage.tw/photo/${DEFAULT_WIDTH}x${DEFAULT_HEIGHT}/cccccc/000000/${encodedText}`
      ];
    });
  }
}
