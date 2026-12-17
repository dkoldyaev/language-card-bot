import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(1),
  PORT: z.string().min(1),
  MERCURE_URL: z.string().min(1),
  MERCURE_JWT: z.string().min(1),
  MERCURE_JWT_KEY: z.string().min(1),
  TRANSLATOR_API_URL: z.string().min(1),
  DEFINER_API_URL: z.string().min(1),
  DEFINER_APP_TYPE: z.enum(['mistral', 'gemini', 'mock', 'freedictionary']),
  TRANSLATOR_APP_TYPE: z.enum(['googletranslate', 'mock', 'laratranslate', 'llm', 'mistral', 'gemini']),
  BASE_DOMAIN: z.string().min(1),
  REDIS_URL: z.string().min(1),
  CORS_ORIGIN: z.string().min(1),
  // Google sign-in; may be left empty only while test auth is on (compose passes it as `${GOOGLE_CLIENT_ID:-}`)
  GOOGLE_CLIENT_ID: z
    .string()
    .optional()
    .transform((value) => (value === undefined || value === '' ? null : value)),
  ENABLE_TEST_AUTH: z.enum(['true', 'false']),
  ENABLE_DB_LOGGING: z.enum(['true', 'false']),
  ANONYMOUS_SESSIONS_PER_IP_HOURLY: z.string().regex(/^\d+$/),
  GUEST_AI_DAILY_LIMIT: z.string().regex(/^\d+$/),
  LLM_API_URL: z.string().min(1),
  LLM_PROVIDER: z.enum(['mistral', 'gemini', 'mock']),
  LLM_MODEL: z.string().min(1),
  // Model info endpoint of the LLM service (output token limit), used to size LLM requests
  LLM_MODELS_API_URL: z.string().min(1),
  // Timeout of one call to the LLM service; must cover Gemini Flex queueing and retries
  LLM_API_TIMEOUT_MS: z.string().regex(/^\d+$/).transform(Number),
  // Batch jobs endpoint of the LLM service, and how often a running batch job is checked
  LLM_BATCHES_API_URL: z.string().min(1),
  LLM_BATCH_POLL_INTERVAL_MS: z.string().regex(/^\d+$/).transform(Number),
  IMAGE_GENERATOR_API_URL: z.string().min(1),
  IMAGE_GENERATOR_PROVIDER: z.enum(['mock', 'unsplash', 'pexels', 'pixabay', 'wikimedia']),
  SUPPORTED_LANGUAGES: z.string().min(1),
});

const parsedEnv = envSchema
  .superRefine((data, ctx) => {
    // Without test auth, Google is the only way to sign in
    if (data.ENABLE_TEST_AUTH === 'false' && data.GOOGLE_CLIENT_ID === null) {
      ctx.addIssue({ code: 'custom', path: ['GOOGLE_CLIENT_ID'], message: 'required when ENABLE_TEST_AUTH=false' });
    }
  })
  .safeParse(process.env);

if (!parsedEnv.success) {
  console.error('❌ Invalid environment variables in Base service:');
  parsedEnv.error.issues.forEach(issue => {
    console.error(`  - ${issue.path.join('.')}: ${issue.message}`);
  });
  process.exit(1);
}

export const env = parsedEnv.data;
