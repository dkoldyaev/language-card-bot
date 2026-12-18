import { describe, expect, it } from 'vitest';
import { MockImageAdapter } from './MockImageAdapter';

describe('MockImageAdapter', () => {
  it('generates mock URLs with encoded keywords', async () => {
    const adapter = new MockImageAdapter(0);
    const result = await adapter.generate(['car part air filter', 'cat pet'], { perQuery: 3 });

    expect(result).toHaveLength(2);
    expect(result[0].map((image) => image.url)).toEqual([
      'https://mockimage.tw/photo/640x480/282c34/61dafb/car%20part%20air%20filter',
      'https://mockimage.tw/photo/640x480/cccccc/000000/car%20part%20air%20filter'
    ]);
    expect(result[1].map((image) => image.url)).toEqual([
      'https://mockimage.tw/photo/640x480/282c34/61dafb/cat%20pet',
      'https://mockimage.tw/photo/640x480/cccccc/000000/cat%20pet'
    ]);
    expect(result[0][0]).toMatchObject({ hotlink: true, authorName: 'Mock Author', providerName: 'Mock' });
  });

  it('returns empty string for empty keywords group without fallback', async () => {
    const adapter = new MockImageAdapter(0);
    const result = await adapter.generate([''], { perQuery: 3 });

    expect(result).toEqual([[]]);
  });
});
