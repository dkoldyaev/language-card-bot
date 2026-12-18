import type { IImageGenerator } from '../core/IImageGenerator';
import type { ImageResult, SearchOptions } from '../types/image';

interface UnsplashPhoto {
  alt_description: string | null;
  description: string | null;
  urls: {
    raw: string;
    full: string;
    regular: string;
    small: string;
    thumb: string;
  };
  links: {
    html: string;
    download_location: string;
  };
  user: {
    name: string;
    links: {
      html: string;
    };
  };
}

interface UnsplashSearchResponse {
  total: number;
  total_pages: number;
  results: UnsplashPhoto[];
}

/**
 * Unsplash API guidelines: show the hotlinked `urls.*` as returned (they carry `ixid`),
 * credit "Photo by {name} on Unsplash" with links that carry utm_source={app}&utm_medium=referral,
 * and report each use of a photo to its `links.download_location` (only photos put on a card,
 * not every search result).
 */
export class UnsplashImageAdapter implements IImageGenerator {
  constructor(
    private readonly accessKey: string,
    private readonly appName: string,
    private readonly timeoutMs: number
  ) {}

  async generate(queries: string[], options: SearchOptions): Promise<ImageResult[][]> {
    return Promise.all(queries.map((query) => this.fetchSingle(query.trim(), options)));
  }

  /** A failed report must not lose the card its picture: it is logged, not thrown. */
  async reportUses(useUrls: string[]): Promise<void> {
    await Promise.all(
      useUrls.map(async (useUrl) => {
        try {
          const response = await fetch(useUrl, { headers: this.headers(), signal: AbortSignal.timeout(this.timeoutMs) });
          if (!response.ok) {
            console.error(`Unsplash download tracking failed (${response.status}) for ${useUrl}`);
          }
        } catch (error: unknown) {
          console.error(`Unsplash download tracking failed for ${useUrl}:`, error);
        }
      })
    );
  }

  private async fetchSingle(query: string, options: SearchOptions): Promise<ImageResult[]> {
    if (query.length === 0) {
      return [];
    }

    const url = `https://api.unsplash.com/search/photos?query=${encodeURIComponent(query)}&per_page=${Math.min(options.perQuery, 30)}`;

    const response = await fetch(url, { headers: this.headers(), signal: AbortSignal.timeout(this.timeoutMs) });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Unsplash API error (${response.status}): ${errorText}`);
    }

    const data = (await response.json()) as UnsplashSearchResponse;
    const photos = (data.results ?? []).filter((photo) => photo.urls?.regular);

    return photos.map((photo) => ({
      url: photo.urls.regular,
      hotlink: true,
      authorName: photo.user.name,
      authorUrl: this.withReferral(photo.user.links.html),
      pageUrl: this.withReferral(photo.links.html),
      providerName: 'Unsplash',
      providerUrl: this.withReferral('https://unsplash.com/'),
      license: null,
      description: photo.alt_description ?? photo.description ?? '',
      useUrl: photo.links.download_location,
    }));
  }

  private headers(): Record<string, string> {
    return {
      Authorization: `Client-ID ${this.accessKey}`,
      'Accept-Version': 'v1',
    };
  }

  private withReferral(link: string): string {
    const url = new URL(link);
    url.searchParams.set('utm_source', this.appName);
    url.searchParams.set('utm_medium', 'referral');
    return url.toString();
  }
}
