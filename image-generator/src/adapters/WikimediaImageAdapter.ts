import type { IImageGenerator } from '../core/IImageGenerator';
import type { ImageResult, SearchOptions } from '../types/image';

interface WikimediaMetadataValue {
  value?: string;
}

interface WikimediaImageInfo {
  url: string;
  mime?: string;
  descriptionurl?: string;
  thumburl?: string;
  extmetadata?: {
    Artist?: WikimediaMetadataValue;
    LicenseShortName?: WikimediaMetadataValue;
    ImageDescription?: WikimediaMetadataValue;
  };
}

interface WikimediaPage {
  pageid?: number;
  ns?: number;
  title?: string;
  /** Rank in the search results; the pages object itself is keyed by page id. */
  index?: number;
  imageinfo?: WikimediaImageInfo[];
}

interface WikimediaResponse {
  error?: { code: string; info: string };
  query?: {
    pages?: Record<string, WikimediaPage>;
  };
}

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The file name without "File:" and its extension, and the start of its description. */
function describe(page: WikimediaPage, info: WikimediaImageInfo): string {
  const title = (page.title ?? '').replace(/^File:/, '').replace(/\.[a-z0-9]+$/i, '');
  const text = stripHtml(info.extmetadata?.ImageDescription?.value ?? '').slice(0, 200);
  return text ? `${title}. ${text}` : title;
}

/** Commons "Artist" is HTML, often a link to the author's user page. */
function parseArtist(html: string): { name: string; url: string | null } {
  const name = stripHtml(html);
  const href = html.match(/href="([^"]+)"/)?.[1] ?? null;
  const url = href === null ? null : href.startsWith('//') ? `https:${href}` : href.startsWith('/') ? `https://commons.wikimedia.org${href}` : href;
  return { name, url: url?.startsWith('http') ? url : null };
}

/**
 * Wikimedia Commons files come under different free licences, most of which ask to name
 * the author and the licence and to link the file page. upload.wikimedia.org answers repeated
 * hotlinks with 429, so pictures are copied to our own server.
 */
export class WikimediaImageAdapter implements IImageGenerator {
  constructor(
    private readonly userAgent: string,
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

    const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(query)}&gsrnamespace=6&gsrlimit=${Math.min(options.perQuery * 2, 50)}&prop=imageinfo&iiprop=url|mime|extmetadata&iiextmetadatafilter=Artist|LicenseShortName|ImageDescription&iiurlwidth=640&format=json`;

    const response = await fetch(url, {
      headers: {
        'User-Agent': this.userAgent,
      },
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Wikimedia Commons API error (${response.status}): ${errorText}`);
    }

    const data = (await response.json()) as WikimediaResponse;
    // Commons reports some failures with HTTP 200, e.g. "cirrussearch-too-busy-error"; treating them
    // as "nothing found" would leave the card without pictures instead of retrying later
    if (data.error) {
      throw new Error(`Wikimedia Commons API error (${data.error.code}): ${data.error.info}`);
    }
    const pages = Object.values(data.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));

    const results: ImageResult[] = [];
    for (const page of pages) {
      const info = page.imageinfo?.[0];
      const imageUrl = info?.thumburl || info?.url;
      if (!info?.mime?.startsWith('image/') || !imageUrl || !info.descriptionurl) continue;

      const artist = parseArtist(info.extmetadata?.Artist?.value ?? '');
      if (artist.name.length === 0) continue;

      results.push({
        url: imageUrl,
        hotlink: false,
        authorName: artist.name,
        authorUrl: artist.url,
        pageUrl: info.descriptionurl,
        providerName: 'Wikimedia Commons',
        providerUrl: 'https://commons.wikimedia.org/',
        license: info.extmetadata?.LicenseShortName?.value?.trim() || null,
        description: describe(page, info),
        useUrl: null,
      });
      if (results.length === options.perQuery) break;
    }

    return results;
  }
}
