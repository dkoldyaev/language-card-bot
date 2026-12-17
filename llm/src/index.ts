import dotenv from 'dotenv';
import express from 'express';
import type { ErrorCode } from './core/contract';
import { env, NotConfiguredError } from './core/env';
import { InvalidOutputError, OutputTruncatedError } from './core/ILLMProvider';
import { batchesRouter } from './routes/batches';
import { generateRouter } from './routes/generate';
import { modelsRouter } from './routes/models';

dotenv.config();

const app = express();
app.use(express.json({ limit: '10mb' }));

app.use('/api/v1/generate', generateRouter);
app.use('/api/v1/models', modelsRouter);
app.use('/api/v1/batches', batchesRouter);

app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

// Global error handler
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const send = (status: number, error: ErrorCode, message: string) => res.status(status).json({ error, message });
  if (err instanceof NotConfiguredError) {
    send(400, 'NOT_CONFIGURED', err.message);
    return;
  }
  if (err instanceof OutputTruncatedError) {
    send(422, 'OUTPUT_TRUNCATED', err.message);
    return;
  }
  if (err instanceof InvalidOutputError) {
    send(502, 'INVALID_OUTPUT', err.message);
    return;
  }
  console.error('Unhandled error in LLM service:', err);
  send(500, 'INTERNAL', err instanceof Error ? err.message : String(err));
});

const PORT = env.PORT;

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`LLM service listening on port ${PORT}`);
  });
}

export default app;
