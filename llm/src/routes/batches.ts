import { type NextFunction, type Request, type Response, Router } from 'express';
import { z } from 'zod';
import { BatchStatusQuerySchema, CreateBatchRequestSchema } from '../core/contract';
import { LLMProviderFactory } from '../core/LLMProviderFactory';

const router = Router();

/** POST /api/v1/batches → { id }: submits the requests as one batch job of the provider. */
router.post('/', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const parseResult = CreateBatchRequestSchema.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({ error: 'INVALID_REQUEST', message: z.prettifyError(parseResult.error) });
      return;
    }
    const { provider, model, requests } = parseResult.data;
    const id = await LLMProviderFactory.getProvider(provider).createBatch(model, requests);
    res.status(201).json({ id });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/v1/batches/:id?provider=gemini → BatchStatus; results follow the request order.
 * Results are not checked against the request schemas here (the job keeps no copy of them):
 * the caller parses each one with the schema it sent.
 */
router.get('/:id', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const parseResult = BatchStatusQuerySchema.safeParse(req.query);
    if (!parseResult.success) {
      res.status(400).json({ error: 'INVALID_REQUEST', message: z.prettifyError(parseResult.error) });
      return;
    }
    const status = await LLMProviderFactory.getProvider(parseResult.data.provider).getBatch(String(req.params.id));
    res.json(status);
  } catch (error) {
    next(error);
  }
});

export { router as batchesRouter };
