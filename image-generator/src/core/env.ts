import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  PORT: z.string().min(1),
  IMAGE_GENERATOR_PROVIDER: z.enum([
    'mock',
    'unsplash',
    'pexels',
    'pixabay',
    'wikimedia',
  ]),
  CACHE_URL: z.string().min(1),
  MOCK_TIMEOUT: z.string().regex(/^\d+$/).transform(Number),
  UNSPLASH_ACCESS_KEY: z.string().min(1),
  PEXELS_API_KEY: z.string().min(1),
  PIXABAY_API_KEY: z.string().min(1),
  WIKIMEDIA_USER_AGENT: z.string().min(1),
});

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
  console.error('❌ Invalid environment variables in Image Generator service:');
  for (const issue of parsedEnv.error.issues) {
    console.error(`  - ${issue.path.join('.')}: ${issue.message}`);
  }
  process.exit(1);
}

export const env = parsedEnv.data;
