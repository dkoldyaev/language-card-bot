import { type NextFunction, type Request, type Response, Router } from 'express';
import { z } from 'zod';
import { LLMProviderFactory } from '../core/LLMProviderFactory';

const router = Router();

const ProviderSchema = z.enum(['mistral', 'gemini', 'mock'] as const);

const CreateBatchSchema = z.object({
  provider: ProviderSchema,
  model: z.string().min(1, 'Model is required'),
  requests: z
    .array(
      z.object({
        prompt: z.string().min(1, 'Prompt is required'),
        jsonFormat: z.union([z.string().min(1), z.record(z.string(), z.unknown())]),
      })
    )
    .min(1, 'At least one request is required'),
});

/** POST /api/v1/batches → { id }: submits the requests as one batch job of the provider. */
router.post('/', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const parseResult = CreateBatchSchema.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({ error: 'Invalid request data', details: parseResult.error.issues });
      return;
    }
    const { provider, model, requests } = parseResult.data;
    const id = await LLMProviderFactory.getProvider(provider).createBatch(model, requests);
    res.status(201).json({ id });
  } catch (error) {
    next(error);
  }
});

/** GET /api/v1/batches/:id?provider=gemini → { state, results? , error? }; results follow the request order. */
router.get('/:id', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const provider = ProviderSchema.safeParse(req.query.provider);
    if (!provider.success) {
      res.status(400).json({ error: 'Invalid request data', details: provider.error.issues });
      return;
    }
    const status = await LLMProviderFactory.getProvider(provider.data).getBatch(String(req.params.id));
    res.json(status);
  } catch (error) {
    next(error);
  }
});

export { router as batchesRouter };
