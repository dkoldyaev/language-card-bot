import crypto from 'node:crypto';
import { type NextFunction, type Request, type Response, Router } from 'express';
import { z } from 'zod';
import { redisClient } from '../core/cache';
import { GenerateRequestSchema } from '../core/contract';
import { assertMatchesSchema, InvalidOutputError } from '../core/ILLMProvider';
import { LLMProviderFactory } from '../core/LLMProviderFactory';

const router = Router();

router.post('/', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const parseResult = GenerateRequestSchema.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({ error: 'INVALID_REQUEST', message: z.prettifyError(parseResult.error) });
      return;
    }

    const { prompt, provider, model, jsonSchema, serviceTier } = parseResult.data;

    const hash = crypto.createHash('sha256').update(`${prompt}:${JSON.stringify(jsonSchema)}`).digest('hex');
    const cacheKey = `llm:${provider}:${model}:${hash}`;

    const cachedResult = await redisClient.get(cacheKey);
    if (cachedResult) {
      const cachedData: unknown = JSON.parse(cachedResult);
      try {
        assertMatchesSchema(provider, model, jsonSchema, cachedData);
        res.json({ data: cachedData });
        return;
      } catch (err: unknown) {
        // Cached before answers were checked against the schema: ask the model again
        if (!(err instanceof InvalidOutputError)) throw err;
      }
    }

    const result = await LLMProviderFactory.getProvider(provider).generate({ prompt, model, jsonSchema, serviceTier });
    assertMatchesSchema(provider, model, jsonSchema, result);

    // Cache for 1 year
    await redisClient.set(cacheKey, JSON.stringify(result), 'EX', 365 * 24 * 60 * 60);

    res.json({ data: result });
  } catch (error) {
    next(error);
  }
});

export { router as generateRouter };
