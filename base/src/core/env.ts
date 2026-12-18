import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

/** The image banks the image-generator can search. */
export const IMAGE_PROVIDERS = ['mock', 'unsplash', 'pexels', 'pixabay', 'wikimedia'] as const;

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
  // The image bank searched for each kind of picture: objects (things, animals, places) and
  // scenes (an action, feeling or role shown by a typical situation)
  IMAGE_OBJECT_PROVIDER: z.enum(IMAGE_PROVIDERS),
  IMAGE_SCENE_PROVIDER: z.enum(IMAGE_PROVIDERS),
  // Search jobs started per window, to stay inside the strictest selected bank's API limit
  // (a job makes one image-generator call with up to 2 searches)
  IMAGE_QUEUE_RATE_MAX: z.string().regex(/^[1-9]\d*$/).transform(Number),
  IMAGE_QUEUE_RATE_DURATION_MS: z.string().regex(/^[1-9]\d*$/).transform(Number),
  // Longest wait for the image-generator, and for downloading a copy of a picture that may not be hotlinked
  IMAGE_GENERATOR_TIMEOUT_MS: z.string().regex(/^[1-9]\d*$/).transform(Number),
  IMAGE_DOWNLOAD_TIMEOUT_MS: z.string().regex(/^[1-9]\d*$/).transform(Number),
  // Image searches are written by the LLM for many meanings per call: "direct" calls it at once,
  // "batch" goes through the provider's Batch API (half price, minutes to hours)
  IMAGE_QUERY_LLM_MODE: z.enum(['direct', 'batch']),
  // Meanings per LLM call, and how long new meanings wait for others to join their batch
  IMAGE_QUERY_BATCH_SIZE: z.string().regex(/^[1-9]\d*$/).transform(Number),
  IMAGE_QUERY_COALESCE_MS: z.string().regex(/^[1-9]\d*$/).transform(Number),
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
