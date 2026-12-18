import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const TRANSLATOR_APPS = ['googletranslate', 'mock', 'laratranslate', 'llm', 'mistral', 'gemini'] as const;

/**
 * A variable only some translator apps need. Unset or empty means "not configured":
 * docker compose passes such variables as `${VAR:-}`, so it cannot leave them out.
 */
function appSpecific<T extends z.ZodType>(schema: T) {
  return z
    .preprocess((value) => (value === '' ? undefined : value), schema.optional())
    .transform((value) => (value === undefined ? null : value));
}

const envSchema = z.object({
  PORT: z.string().min(1),
  CACHE_URL: z.string().min(1),
  APP_TYPE: z.enum(TRANSLATOR_APPS),
  GOOGLE_TRANSLATE_API_KEY: appSpecific(z.string()),
  LARA_ACCESS_KEY_ID: appSpecific(z.string()),
  LARA_ACCESS_KEY_SECRET: appSpecific(z.string()),
  LLM_SERVICE_URL: appSpecific(z.string()),
  LLM_PROVIDER: appSpecific(z.enum(['mistral', 'gemini', 'mock'])),
  LLM_MODEL: appSpecific(z.string()),
  MOCK_TIMEOUT: appSpecific(z.string().regex(/^\d+$/).transform(Number)),
  // Batch endpoint of the LLM service and how often a running job is checked: needed only by
  // requests in batch mode (llmMode "batch"), whatever the app
  LLM_BATCHES_URL: appSpecific(z.string()),
  LLM_BATCH_POLL_INTERVAL_MS: appSpecific(z.string().regex(/^\d+$/).transform(Number)),
});

type Env = z.infer<typeof envSchema>;
type AppSpecificKey = {
  [K in keyof Env]: null extends Env[K] ? K : never;
}[keyof Env];

/** What each translator app needs when it uses this service's env (not a caller-chosen LLM). */
export const APP_REQUIREMENTS: Record<(typeof TRANSLATOR_APPS)[number], AppSpecificKey[]> = {
  googletranslate: ['GOOGLE_TRANSLATE_API_KEY'],
  laratranslate: ['LARA_ACCESS_KEY_ID', 'LARA_ACCESS_KEY_SECRET'],
  mock: ['MOCK_TIMEOUT'],
  llm: ['LLM_SERVICE_URL', 'LLM_PROVIDER', 'LLM_MODEL'],
  mistral: ['LLM_SERVICE_URL', 'LLM_MODEL'],
  gemini: ['LLM_SERVICE_URL', 'LLM_MODEL'],
};

const parsedEnv = envSchema
  .superRefine((data, ctx) => {
    for (const key of APP_REQUIREMENTS[data.APP_TYPE]) {
      if (data[key] === null) {
        ctx.addIssue({ code: 'custom', path: [key], message: `required when APP_TYPE=${data.APP_TYPE}` });
      }
    }
  })
  .safeParse(process.env);

if (!parsedEnv.success) {
  console.error('❌ Invalid environment variables in Translator service:');
  parsedEnv.error.issues.forEach(issue => {
    console.error(`  - ${issue.path.join('.')}: ${issue.message}`);
  });
  process.exit(1);
}

export const env = parsedEnv.data;

/** A request asked for a translator app whose variables this service was not given. */
export class NotConfiguredError extends Error {}

/** The value of an app-specific variable, or NotConfiguredError when the app asked for is not set up here. */
export function configured<K extends AppSpecificKey>(key: K, app: string): NonNullable<Env[K]> {
  const value = env[key];
  if (value === null) {
    throw new NotConfiguredError(`Translator app "${app}" is not configured in this service: ${key} is not set`);
  }
  return value as NonNullable<Env[K]>;
}
