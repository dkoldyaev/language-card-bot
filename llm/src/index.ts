import dotenv from 'dotenv';
import express from 'express';
import { env } from './core/env';
import { OutputTruncatedError } from './core/ILLMProvider';
import { batchesRouter } from './routes/batches';
import { generateRouter } from './routes/generate';
import { modelsRouter } from './routes/models';

dotenv.config();

const app = express();
app.use(express.json({ limit: '10mb' }));

app.use('/api/v1/generate', generateRouter);
app.use('/api/v1/llm/generate', generateRouter);
app.use('/api/v1/models', modelsRouter);
app.use('/api/v1/batches', batchesRouter);

app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

// Global error handler
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err instanceof OutputTruncatedError) {
    res.status(422).json({ error: 'OUTPUT_TRUNCATED', message: err.message });
    return;
  }
  console.error('Unhandled error in LLM service:', err);
  const message = err instanceof Error ? err.message : String(err);
  res.status(500).json({ error: 'Internal Server Error', message });
});

const PORT = env.PORT;

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`LLM service listening on port ${PORT}`);
  });
}

export default app;
