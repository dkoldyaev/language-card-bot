import type { Image, Prisma } from '@prisma/client';
import { z } from 'zod';

/** One picture as the image-generator returns it, with the credit its provider's terms ask for. */
export const GeneratedImageSchema = z.strictObject({
  url: z.url(),
  /** False when the provider forbids permanent hotlinking: the picture must be served from our own copy. */
  hotlink: z.boolean(),
  authorName: z.string().min(1),
  authorUrl: z.url().nullable(),
  pageUrl: z.url(),
  providerName: z.string().min(1),
  providerUrl: z.url(),
  license: z.string().min(1).nullable(),
  /** What the provider says the picture shows (its tags, alt text or title), for the review. */
  description: z.string(),
  /** Where to report that the picture was put on a card, when the provider asks for that (Unsplash). */
  useUrl: z.url().nullable(),
});

export type GeneratedImage = z.infer<typeof GeneratedImageSchema>;

export const GeneratedImagesResponseSchema = z.array(z.array(GeneratedImageSchema));

/**
 * Rows saved before credits were kept have no page, author or provider. Showing them would break
 * the providers' terms, so they are neither shown nor reused.
 */
export const CREDITED_IMAGE = {
  pageUrl: { not: null },
  authorName: { not: null },
  providerName: { not: null },
  providerUrl: { not: null },
} satisfies Prisma.ImageWhereInput;

/** A picture as clients get it. A hosted picture is served by GET /api/v1/image/:id/file, not from `url`. */
export interface CardImage {
  id: number;
  url: string;
  source: string;
  hosted: boolean;
  authorName: string;
  authorUrl: string | null;
  pageUrl: string;
  providerName: string;
  providerUrl: string;
  license: string | null;
}

type ImageRow = Pick<
  Image,
  'id' | 'url' | 'source' | 'hosted' | 'authorName' | 'authorUrl' | 'pageUrl' | 'providerName' | 'providerUrl' | 'license'
>;

/** The client view of a row, or null for a row without the credit it must be shown with. */
export function toCardImage(row: ImageRow): CardImage | null {
  if (row.pageUrl === null || row.authorName === null || row.providerName === null || row.providerUrl === null) {
    return null;
  }
  return {
    id: row.id,
    url: row.url,
    source: row.source,
    hosted: row.hosted,
    authorName: row.authorName,
    authorUrl: row.authorUrl,
    pageUrl: row.pageUrl,
    providerName: row.providerName,
    providerUrl: row.providerUrl,
    license: row.license,
  };
}
