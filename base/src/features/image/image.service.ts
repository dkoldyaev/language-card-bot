import { env, type IMAGE_PROVIDERS } from '../../core/env';
import { prisma } from '../../prisma';
import { type CardImage, type GeneratedImage, GeneratedImagesResponseSchema, toCardImage } from './image.type';
import { type FoundImage, normalizeQuery, type PhotoKind } from './image_query.service';

/** A Pixabay picture is copied to our server; refuse anything bigger than a 640px photo can be. */
const MAX_HOSTED_IMAGE_BYTES = 5 * 1024 * 1024;

export type ImageProvider = (typeof IMAGE_PROVIDERS)[number];

/** The image bank searched for a kind of photo. */
export function providerFor(kind: Exclude<PhotoKind, 'none'>): ImageProvider {
  return kind === 'object' ? env.IMAGE_OBJECT_PROVIDER : env.IMAGE_SCENE_PROVIDER;
}

/** Photos found for each query, in the same order; `perQuery` photos at most per query. */
export async function fetchImagesFromGenerator(
  queries: string[],
  options: { provider: ImageProvider; perQuery: number }
): Promise<GeneratedImage[][]> {
  const response = await fetch(env.IMAGE_GENERATOR_API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ queries, provider: options.provider, perQuery: options.perQuery }),
    // The image-generator gives up on each image bank after its own timeout; this covers the rest
    signal: AbortSignal.timeout(env.IMAGE_GENERATOR_TIMEOUT_MS),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Image Generator API error (${response.status}): ${errorText}`);
  }

  return GeneratedImagesResponseSchema.parse(await response.json());
}

/** Our own copy of a picture whose provider forbids permanent hotlinking, or null when it cannot be had. */
async function downloadImage(url: string): Promise<{ data: Buffer<ArrayBuffer>; contentType: string } | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(env.IMAGE_DOWNLOAD_TIMEOUT_MS) });
    const contentType = response.headers.get('content-type')?.split(';')[0].trim() ?? '';
    if (!response.ok || !contentType.startsWith('image/')) {
      console.error(`Could not copy image ${url}: HTTP ${response.status}, ${contentType || 'no content type'}`);
      return null;
    }
    // A Buffer, not a plain Uint8Array: Prisma walks a Uint8Array in a nested create key by key,
    // blocking the process for seconds per picture
    const data = Buffer.from(await response.arrayBuffer());
    if (data.byteLength === 0 || data.byteLength > MAX_HOSTED_IMAGE_BYTES) {
      console.error(`Could not copy image ${url}: ${data.byteLength} bytes`);
      return null;
    }
    return { data, contentType };
  } catch (error) {
    console.error(`Could not copy image ${url}:`, error);
    return null;
  }
}

/** Photos found by all `queries`, the first search's first, each photo once. */
export async function searchCandidates(
  queries: string[],
  options: { provider: ImageProvider; perQuery: number }
): Promise<FoundImage[]> {
  const groups = await fetchImagesFromGenerator(queries, options);
  const seen = new Set<string>();
  const result: FoundImage[] = [];
  groups.forEach((images, i) => {
    for (const image of images) {
      if (seen.has(image.pageUrl)) continue;
      seen.add(image.pageUrl);
      result.push({ ...image, query: queries[i] });
    }
  });
  return result;
}

/** Saves the photos the review kept and attaches them to the meaning; a photo that may not be hotlinked is copied. */
export async function attachFoundImages(
  definitionId: number,
  images: FoundImage[],
  provider: ImageProvider
): Promise<CardImage[]> {
  return saveImages(images, provider, definitionId);
}

/** Saves the photos the review kept for a meaning that is not a saved definition (a preset's); a photo that may not be hotlinked is copied. */
export async function saveFoundImages(images: FoundImage[], provider: ImageProvider): Promise<CardImage[]> {
  return saveImages(images, provider, null);
}

async function saveImages(images: FoundImage[], provider: ImageProvider, definitionId: number | null): Promise<CardImage[]> {
  const definitions = definitionId === null ? undefined : { connect: { id: definitionId } };
  const attached: CardImage[] = [];
  for (const found of images) {
    const copy = found.hotlink ? null : await downloadImage(found.url);
    if (!found.hotlink && copy === null) {
      // Showing the provider's URL instead would break its terms
      continue;
    }

    const image = await prisma.image.upsert({
      where: { pageUrl: found.pageUrl },
      update: { definitions },
      create: {
        url: found.url,
        source: provider,
        text: normalizeQuery(found.query),
        hosted: !found.hotlink,
        authorName: found.authorName,
        authorUrl: found.authorUrl,
        pageUrl: found.pageUrl,
        providerName: found.providerName,
        providerUrl: found.providerUrl,
        license: found.license,
        file: copy === null ? undefined : { create: copy },
        definitions,
      },
    });
    const cardImage = toCardImage(image);
    if (cardImage !== null) attached.push(cardImage);
  }
  return attached;
}

/**
 * Tells the bank which of its photos went on a card, for banks that ask for it (Unsplash counts
 * downloads). A failed report does not undo the card's picture, so it is only logged.
 */
export async function reportImageUses(provider: ImageProvider, images: FoundImage[]): Promise<void> {
  const useUrls = images.flatMap((image) => (image.useUrl === null ? [] : [image.useUrl]));
  if (useUrls.length === 0) return;
  try {
    const response = await fetch(`${env.IMAGE_GENERATOR_API_URL}/uses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider, useUrls }),
      signal: AbortSignal.timeout(env.IMAGE_GENERATOR_TIMEOUT_MS),
    });
    if (!response.ok) {
      console.error(`Could not report image uses to ${provider}: HTTP ${response.status} ${await response.text()}`);
    }
  } catch (error) {
    console.error(`Could not report image uses to ${provider}:`, error);
  }
}
