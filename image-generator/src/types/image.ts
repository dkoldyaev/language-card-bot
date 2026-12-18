export const IMAGE_PROVIDERS = [
  'mock',
  'unsplash',
  'pexels',
  'pixabay',
  'wikimedia',
] as const;

export type ImageProviderType = (typeof IMAGE_PROVIDERS)[number];

/**
 * One found picture with what its provider's terms ask an app to show next to it.
 * - Unsplash: "Photo by {author} on Unsplash", both links with utm_source/utm_medium=referral.
 * - Pexels: "Photo by {author} on Pexels", a link to the photo page and a prominent link to Pexels.
 * - Pixabay: "by {author} via Pixabay"; its URLs may only be shown temporarily (webformatURL lives 24h).
 * - Wikimedia Commons: the author and the file's licence, linked to the file page.
 */
export interface ImageResult {
  /** The picture to show. */
  url: string;
  /** False when the provider forbids permanent hotlinking: the picture must be copied to our own server. */
  hotlink: boolean;
  authorName: string;
  /** The author's profile page, when the provider has one. */
  authorUrl: string | null;
  /** The picture's own page at the provider. */
  pageUrl: string;
  /** The provider's name as it is credited, e.g. "Unsplash". */
  providerName: string;
  /** The link the credit gives to the provider. */
  providerUrl: string;
  /** The licence to name, when the provider's content comes under different licences. */
  license: string | null;
  /** What the provider says the picture shows (its tags, alt text or title), for checking it fits. */
  description: string;
  /** Where to report that the picture was put on a card, when the provider asks for that (Unsplash). */
  useUrl: string | null;
}

/** How one search is made. */
export interface SearchOptions {
  /** How many pictures to ask the provider for; the caller picks the ones that fit. */
  perQuery: number;
}
