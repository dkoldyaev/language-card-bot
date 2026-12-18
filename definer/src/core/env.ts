import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const DEFINER_APPS = ['freedictionary', 'mock', 'llm', 'mistral', 'gemini'] as const;

/**
 * A variable only some definer apps need. Unset or empty means "not configured":
 * docker compose passes such variables as `${VAR:-}`, so it cannot leave them out.
 */
function appSpecific<T extends z.ZodType>(schema: T) {
  return z
    .preprocess((value) => (value === '' ? undefined : value), schema.optional())
    .transform((value) => (value === undefined ? null : value));
}

const envSchema = z.object({
  PORT: z.string().min(1),
  // Redis of the definitions cache and of the LLM job queue
  CACHE_URL: z.string().min(1),
  DEFINER_APP_TYPE: z.enum(DEFINER_APPS),
  LLM_SERVICE_URL: appSpecific(z.string()),
  LLM_PROVIDER: appSpecific(z.enum(['mistral', 'gemini', 'mock'])),
  LLM_MODEL: appSpecific(z.string()),
  MOCK_TIMEOUT: appSpecific(z.string().regex(/^\d+$/).transform(Number)),
  TRANSLATOR_API_URL: appSpecific(z.string()),
  TRANSLATOR_APP_TYPE: appSpecific(z.enum(['googletranslate', 'mock', 'laratranslate', 'llm', 'mistral', 'gemini'])),
  // Batch endpoint of the LLM service and how often a running job is checked: needed only by
  // requests in batch mode (llmMode "batch"), whatever the app
  LLM_BATCHES_URL: appSpecific(z.string()),
  LLM_BATCH_POLL_INTERVAL_MS: appSpecific(z.string().regex(/^\d+$/).transform(Number)),
});

type Env = z.infer<typeof envSchema>;
type AppSpecificKey = {
  [K in keyof Env]: null extends Env[K] ? K : never;
}[keyof Env];

/** What each definer app needs when it uses this service's env LLM (not a caller-chosen one). */
export const APP_REQUIREMENTS: Record<(typeof DEFINER_APPS)[number], AppSpecificKey[]> = {
  mock: ['MOCK_TIMEOUT'],
  llm: ['LLM_SERVICE_URL', 'LLM_PROVIDER', 'LLM_MODEL'],
  mistral: ['LLM_SERVICE_URL', 'LLM_MODEL'],
  gemini: ['LLM_SERVICE_URL', 'LLM_MODEL'],
  // English definitions come from FreeDictionary; the LLM sets their levels and the Translator translates them
  freedictionary: ['LLM_SERVICE_URL', 'LLM_PROVIDER', 'LLM_MODEL', 'TRANSLATOR_API_URL', 'TRANSLATOR_APP_TYPE'],
};

const parsedEnv = envSchema
  .superRefine((data, ctx) => {
    for (const key of APP_REQUIREMENTS[data.DEFINER_APP_TYPE]) {
      if (data[key] === null) {
        ctx.addIssue({ code: 'custom', path: [key], message: `required when DEFINER_APP_TYPE=${data.DEFINER_APP_TYPE}` });
      }
    }
  })
  .safeParse(process.env);

if (!parsedEnv.success) {
  console.error('❌ Invalid environment variables in Definer service:');
  parsedEnv.error.issues.forEach(issue => {
    console.error(`  - ${issue.path.join('.')}: ${issue.message}`);
  });
  process.exit(1);
}

export const env = parsedEnv.data;

/** A request asked for a definer app whose variables this service was not given. */
export class NotConfiguredError extends Error {}

/** The value of an app-specific variable, or NotConfiguredError when the app asked for is not set up here. */
export function configured<K extends AppSpecificKey>(key: K, app: string): NonNullable<Env[K]> {
  const value = env[key];
  if (value === null) {
    throw new NotConfiguredError(`Definer app "${app}" is not configured in this service: ${key} is not set`);
  }
  return value as NonNullable<Env[K]>;
}
