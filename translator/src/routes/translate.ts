import { type NextFunction, type Request, type Response, Router } from 'express';
import { z } from 'zod';
import { redisClient } from '../core/cache';
import { TranslatorFactory } from '../core/TranslatorFactory';
import { SUPPORTED_LANGUAGES } from '../types/language';

const router = Router();

const LlmOverrideSchema = z.strictObject({
  provider: z.enum(['mistral', 'gemini', 'mock'] as const),
  model: z.string().min(1),
});

/**
 * POST /api/v1/translate → `{ translations }`: one translation per text, in the order of `texts`.
 * `llm` is the caller's LLM for this request, or null to use this service's env LLM. `llmMode`
 * is how the LLM apps ask it: "standard", "flex" (Gemini Flex: half price, minutes of latency;
 * other providers run at standard) or "batch" (provider batch jobs; answers when they finish, minutes to hours).
 */
const TranslateRequestSchema = z.strictObject({
  sourceLanguage: z.enum(SUPPORTED_LANGUAGES),
  targetLanguage: z.enum(SUPPORTED_LANGUAGES),
  texts: z.array(z.string().min(1)).min(1),
  translatorApp: z.enum(['googletranslate', 'mock', 'laratranslate', 'llm', 'mistral', 'gemini'] as const),
  llm: LlmOverrideSchema.nullable(),
  llmMode: z.enum(['standard', 'flex', 'batch']),
});

router.post('/', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const parseResult = TranslateRequestSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      res.status(400).json({ error: 'INVALID_REQUEST', message: z.prettifyError(parseResult.error) });
      return;
    }

    const { sourceLanguage, targetLanguage, texts, translatorApp, llm, llmMode } = parseResult.data;
    // Translations made by a caller-chosen LLM are cached apart from the env LLM's ones
    const cachePrefix = llm ? `translator:${translatorApp}:${llm.provider}:${llm.model}` : `translator:${translatorApp}`;

    // Check cache for all texts in batch using mget
    const cacheKeys = texts.map(
      (text) => `${cachePrefix}:${sourceLanguage}:${targetLanguage}:${text}`
    );
    const cachedTranslations: Array<string | null> = await redisClient.mget(cacheKeys);

    // Identify which texts need translation
    const uncachedIndices: number[] = [];
    const uncachedTexts: string[] = [];

    cachedTranslations.forEach((cached, index) => {
      if (cached === null) {
        uncachedIndices.push(index);
        uncachedTexts.push(texts[index]);
      }
    });

    const finalTranslations: string[] = [...(cachedTranslations as string[])];

    if (uncachedTexts.length > 0) {
      const translator = TranslatorFactory.getTranslator(translatorApp, llm, llmMode);
      const translatedBatch = await translator.translate(uncachedTexts, sourceLanguage, targetLanguage);

      // Save to cache via Redis pipeline and place into finalTranslations
      const pipeline = redisClient.pipeline();
      translatedBatch.forEach((translated, i) => {
        const originalIndex = uncachedIndices[i];
        finalTranslations[originalIndex] = translated;
        const originalText = uncachedTexts[i];
        const cacheKey = `${cachePrefix}:${sourceLanguage}:${targetLanguage}:${originalText}`;
        pipeline.set(cacheKey, translated, 'EX', 365 * 24 * 60 * 60);
      });
      await pipeline.exec();
    }

    res.json({
      translations: finalTranslations,
    });
  } catch (error) {
    next(error);
  }
});

export { router as translateRouter };
