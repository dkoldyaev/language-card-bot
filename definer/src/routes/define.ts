import { type NextFunction, type Request, type Response, Router } from 'express';
import { z } from 'zod';
import { redisClient } from '../core/cache';
import { DefineRequestSchema, DefinitionItemSchema } from '../core/contract';
import { DefinerFactory } from '../core/DefinerFactory';

const router = Router();

const CachedDefinitionsSchema = z.array(DefinitionItemSchema);

/**
 * Part of every cache key. Raise it when definers start answering differently, so words are
 * defined again instead of keeping the old answers for a year.
 * v2: the LLM definer checks senses by agreement of independent drafts and a review.
 * v3: the LLM definer rewrites or drops definitions that contain the word itself.
 */
const CACHE_VERSION = 'v3';

router.post('/', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const parseResult = DefineRequestSchema.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({ error: 'INVALID_REQUEST', message: z.prettifyError(parseResult.error) });
      return;
    }

    const { language, texts, definerApp, llm, llmMode } = parseResult.data;
    // Definitions made by a caller-chosen LLM are cached apart from the env LLM's ones
    const cachePrefix = llm
      ? `definer:${CACHE_VERSION}:${definerApp}:${llm.provider}:${llm.model}`
      : `definer:${CACHE_VERSION}:${definerApp}`;
    const cacheKeys = texts.map((text) => `${cachePrefix}:${language}:${text}`);
    const cached = await redisClient.mget(cacheKeys);

    const finalDefinitions: Array<z.infer<typeof CachedDefinitionsSchema> | null> = cached.map((value) => {
      if (value === null) return null;
      // An entry cached in an older format is defined again
      const parsed = CachedDefinitionsSchema.safeParse(JSON.parse(value));
      return parsed.success ? parsed.data : null;
    });
    const uncachedIndices = finalDefinitions.flatMap((defs, index) => (defs === null ? [index] : []));

    if (uncachedIndices.length > 0) {
      const uncachedTexts = uncachedIndices.map((index) => texts[index]);
      const definedBatch = await DefinerFactory.getDefiner(definerApp, llm, llmMode).defineBatch(uncachedTexts, language);

      const pipeline = redisClient.pipeline();
      definedBatch.forEach((defs, i) => {
        finalDefinitions[uncachedIndices[i]] = defs;
        pipeline.set(cacheKeys[uncachedIndices[i]], JSON.stringify(defs), 'EX', 365 * 24 * 60 * 60);
      });
      await pipeline.exec();
    }

    res.json({ definitions: finalDefinitions });
  } catch (error) {
    next(error);
  }
});

export { router as defineRouter };
