import type { IImageGenerator } from '../core/IImageGenerator';
import type { ImageResult, SearchOptions } from '../types/image';

interface PexelsPhoto {
  id: number;
  url: string;
  photographer: string;
  photographer_url: string;
  alt: string | null;
  src: {
    original: string;
    large2x: string;
    large: string;
    medium: string;
    small: string;
    portrait: string;
    landscape: string;
    tiny: string;
  };
}

interface PexelsSearchResponse {
  total_results: number;
  page: number;
  per_page: number;
  photos: PexelsPhoto[];
}

/**
 * Pexels API guidelines: show a prominent link to Pexels and credit the photographer
 * ("Photo by {name} on Pexels", linked to the photo page).
 */
export class PexelsImageAdapter implements IImageGenerator {
  constructor(
    private readonly apiKey: string,
    private readonly timeoutMs: number
  ) {}

  async generate(queries: string[], options: SearchOptions): Promise<ImageResult[][]> {
    return Promise.all(queries.map((query) => this.fetchSingle(query.trim(), options)));
  }

  async reportUses(): Promise<void> {}

  private async fetchSingle(query: string, options: SearchOptions): Promise<ImageResult[]> {
    if (query.length === 0) {
      return [];
    }

    const url = `https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&per_page=${Math.min(options.perQuery, 80)}`;

    const response = await fetch(url, {
      headers: {
        Authorization: this.apiKey,
      },
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Pexels API error (${response.status}): ${errorText}`);
    }

    const data = (await response.json()) as PexelsSearchResponse;
    return (data.photos ?? [])
      .filter((photo) => photo.src?.medium)
      .map((photo) => ({
        url: photo.src.medium,
        hotlink: true,
        authorName: photo.photographer,
        authorUrl: photo.photographer_url,
        pageUrl: photo.url,
        providerName: 'Pexels',
        providerUrl: 'https://www.pexels.com',
        license: null,
        description: photo.alt ?? '',
        useUrl: null,
      }));
  }
}
