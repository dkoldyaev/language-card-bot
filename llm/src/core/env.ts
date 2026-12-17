import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  PORT: z.string().min(1),
  MISTRAL_API_KEY: z.string().min(1),
  GEMINI_API_KEY: z.string().min(1),
  MOCK_TIMEOUT: z.string().regex(/^\d+$/).transform(Number),
  CACHE_URL: z.string().min(1),
  // Timeout of one Gemini request; Flex requests may queue for up to ~15 minutes
  GEMINI_REQUEST_TIMEOUT_MS: z.string().regex(/^\d+$/).transform(Number),
  // Attempts per Gemini request, including the first; retried on 408/429/5xx (Flex is shed under load)
  GEMINI_RETRY_ATTEMPTS: z.string().regex(/^\d+$/).transform(Number),
});

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
  console.error('❌ Invalid environment variables in LLM service:');
  parsedEnv.error.issues.forEach(issue => {
    console.error(`  - ${issue.path.join('.')}: ${issue.message}`);
  });
  process.exit(1);
}

export const env = parsedEnv.data;
