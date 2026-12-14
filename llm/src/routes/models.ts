import { type NextFunction, type Request, type Response, Router } from 'express';
import { z } from 'zod';
import { LLMProviderFactory } from '../core/LLMProviderFactory';

const router = Router();

const ModelInfoQuerySchema = z.object({
  provider: z.enum(['mistral', 'gemini', 'mock'] as const),
  model: z.string().min(1, 'Model is required'),
});

/** GET /api/v1/models?provider=gemini&model=gemini-3.1-flash-lite → { outputTokenLimit } */
router.get('/', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const parseResult = ModelInfoQuerySchema.safeParse(req.query);
    if (!parseResult.success) {
      res.status(400).json({ error: 'Invalid request data', details: parseResult.error.issues });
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
