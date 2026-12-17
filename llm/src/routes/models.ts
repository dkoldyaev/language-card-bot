import { type NextFunction, type Request, type Response, Router } from 'express';
import { z } from 'zod';
import { ModelInfoQuerySchema } from '../core/contract';
import { LLMProviderFactory } from '../core/LLMProviderFactory';

const router = Router();

/** GET /api/v1/models?provider=gemini&model=gemini-3.1-flash-lite → { outputTokenLimit } */
router.get('/', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const parseResult = ModelInfoQuerySchema.safeParse(req.query);
    if (!parseResult.success) {
      res.status(400).json({ error: 'INVALID_REQUEST', message: z.prettifyError(parseResult.error) });
      return;
    }
    const { provider, model } = parseResult.data;
    const info = await LLMProviderFactory.getProvider(provider).getModelInfo(model);
    res.json(info);
  } catch (error) {
    next(error);
  }
});

export { router as modelsRouter };
