import type { IImageGenerator } from '../core/IImageGenerator';
import type { ImageResult, SearchOptions } from '../types/image';

interface PixabayHit {
  id: number;
  pageURL: string;
  webformatURL: string;
  largeImageURL: string;
  previewURL: string;
  user: string;
  user_id: number;
  tags: string;
}

interface PixabaySearchResponse {
  total: number;
  totalHits: number;
  hits: PixabayHit[];
}

/**
 * Pixabay lists up to ~20 tags, the main subject first; later ones name details in a corner
 * ("jack" on a photo of a classic car) or the season ("spring" on dew drops), which would pass a
 * photo off as showing them.
 */
const MAIN_TAGS = 8;

/**
 * Pixabay API terms: show where the images are from; returned URLs may only be used to show
 * search results for a while (webformatURL is valid for 24 hours), so pictures that are kept
 * must be downloaded to our own server. Responses must be cached for 24 hours.
 */
export class PixabayImageAdapter implements IImageGenerator {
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

    // Pixabay's per_page is 3 to 200
    const perPage = Math.min(Math.max(options.perQuery, 3), 200);
    const url = `https://pixabay.com/api/?key=${encodeURIComponent(this.apiKey)}&q=${encodeURIComponent(query)}&image_type=photo&safesearch=true&per_page=${perPage}`;

    const response = await fetch(url, { signal: AbortSignal.timeout(this.timeoutMs) });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Pixabay API error (${response.status}): ${errorText}`);
    }

    const data = (await response.json()) as PixabaySearchResponse;
    return (data.hits ?? [])
      .filter((hit) => hit.webformatURL)
      .map((hit) => ({
        url: hit.webformatURL,
        hotlink: false,
        authorName: hit.user,
        authorUrl: `https://pixabay.com/users/${encodeURIComponent(hit.user)}-${hit.user_id}/`,
        pageUrl: hit.pageURL,
        providerName: 'Pixabay',
        providerUrl: 'https://pixabay.com/',
        license: null,
        description: (hit.tags ?? '').split(',').map((tag) => tag.trim()).filter(Boolean).slice(0, MAIN_TAGS).join(', '),
        useUrl: null,
      }))
      .slice(0, options.perQuery);
  }
}
