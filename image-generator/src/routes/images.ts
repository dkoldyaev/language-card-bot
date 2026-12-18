import { type NextFunction, type Request, type Response, Router } from 'express';
import { z } from 'zod';
import { redisClient } from '../core/cache';
import { ImageGeneratorFactory } from '../core/ImageGeneratorFactory';
import { IMAGE_PROVIDERS, type ImageProviderType, type ImageResult } from '../types/image';

const router = Router();

const YEAR_SECONDS = 365 * 24 * 60 * 60; // consistent with translator, definer, llm

/**
 * Pixabay asks for responses to be cached for 24 hours, and its picture URLs only live that long,
 * so a cached Pixabay response must not outlive them.
 */
const CACHE_TTL_SECONDS: Record<ImageProviderType, number> = {
  mock: YEAR_SECONDS,
  unsplash: YEAR_SECONDS,
  pexels: YEAR_SECONDS,
  pixabay: 24 * 60 * 60,
  wikimedia: YEAR_SECONDS,
};

export function buildCacheKey(provider: string, query: string, perQuery: number): string {
  // v5: one entry per search query and result count, holding ImageResult objects with attribution and description
  return `image-generator:v5:${provider}:${perQuery}:${query.trim().toLowerCase()}`;
}

const ENGLISH_QUERY_REGEX = /^[a-zA-Z0-9\s-]+$/;

const GenerateImagesRequestSchema = z.object({
  // Search queries as written by the caller; each is sent to the provider as it is
  queries: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(100)
        .regex(ENGLISH_QUERY_REGEX, 'Each query must be in English (ASCII letters, digits, spaces, hyphens)')
    )
    .min(1, 'Queries array must not be empty'),
  provider: z.enum(IMAGE_PROVIDERS),
  // Pictures to ask the provider for per query; the caller checks them and keeps the ones that fit
  perQuery: z.int().min(1).max(30),
});

/** Only Unsplash asks for uses to be reported, to the API host it gave the URL on. */
const ReportUsesRequestSchema = z.object({
  provider: z.enum(IMAGE_PROVIDERS),
  useUrls: z
    .array(z.url().refine((url) => new URL(url).hostname === 'api.unsplash.com', 'Use URLs must be Unsplash API URLs'))
    .min(1),
});

router.post('/', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const parseResult = GenerateImagesRequestSchema.safeParse(req.body);

    if (!parseResult.success) {
      res.status(400).json({
        error: 'Invalid request data',
        details: parseResult.error.issues,
      });
      return;
    }

    const { queries, provider, perQuery } = parseResult.data;

    const cacheKeys = queries.map((query) => buildCacheKey(provider, query, perQuery));
    const cachedRaw: Array<string | null> = await redisClient.mget(cacheKeys);
    const finalImages: Array<ImageResult[] | null> = cachedRaw.map((raw) => (raw ? JSON.parse(raw) : null));

    const uncachedIndices = finalImages.flatMap((cached, index) => (cached === null ? [index] : []));

    if (uncachedIndices.length > 0) {
      const generator = ImageGeneratorFactory.getGenerator(provider);
      const generatedBatch = await generator.generate(
        uncachedIndices.map((index) => queries[index]),
        { perQuery }
      );

      const pipeline = redisClient.pipeline();
      let hasKeysToCache = false;

      generatedBatch.forEach((images, i) => {
        const originalIndex = uncachedIndices[i];
        finalImages[originalIndex] = images;

        if (images.length > 0) {
          pipeline.set(cacheKeys[originalIndex], JSON.stringify(images), 'EX', CACHE_TTL_SECONDS[provider]);
          hasKeysToCache = true;
        }
      });

      if (hasKeysToCache) {
        await pipeline.exec();
      }
    }

    res.json(finalImages);
  } catch (error) {
    next(error);
  }
});

/** POST /uses: the pictures in `useUrls` were put on cards; the provider asks to be told. */
router.post('/uses', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const parseResult = ReportUsesRequestSchema.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({ error: 'Invalid request data', details: parseResult.error.issues });
      return;
    }
    await ImageGeneratorFactory.getGenerator(parseResult.data.provider).reportUses(parseResult.data.useUrls);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

export { router as imagesRouter };
