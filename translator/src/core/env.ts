import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  PORT: z.string().min(1),
  GOOGLE_TRANSLATE_API_KEY: z.string().min(1),
  LARA_ACCESS_KEY_ID: z.string().min(1),
  LARA_ACCESS_KEY_SECRET: z.string().min(1),
  LLM_SERVICE_URL: z.string().min(1),
  LLM_PROVIDER: z.enum(['mistral', 'gemini', 'mock']),
  LLM_MODEL: z.string().min(1),
  MOCK_TIMEOUT: z.string().regex(/^\d+$/).transform(Number),
  CACHE_URL: z.string().min(1),
  APP_TYPE: z.enum(['googletranslate', 'mock', 'laratranslate', 'llm', 'mistral', 'gemini']),
});

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
  console.error('❌ Invalid environment variables in Translator service:');
  parsedEnv.error.issues.forEach(issue => {
    console.error(`  - ${issue.path.join('.')}: ${issue.message}`);
  });
  process.exit(1);
}

export const env = parsedEnv.data;
