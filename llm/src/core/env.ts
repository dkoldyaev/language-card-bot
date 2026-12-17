import dotenv from 'dotenv';
import { z } from 'zod';
import { LLM_PROVIDERS } from './ILLMProvider';

dotenv.config();

/**
 * A variable only some providers need. Unset or empty means "not configured":
 * docker compose passes such variables as `${VAR:-}`, so it cannot leave them out.
 */
function providerSpecific<T extends z.ZodType>(schema: T) {
  return z
    .preprocess((value) => (value === '' ? undefined : value), schema.optional())
    .transform((value) => (value === undefined ? null : value));
}

const number = z.string().regex(/^\d+$/).transform(Number);

const envSchema = z.object({
  PORT: z.string().min(1),
  CACHE_URL: z.string().min(1),
  // Comma-separated providers this service serves, e.g. "mistral,mock"; requests for others are refused
  ENABLED_PROVIDERS: z
    .string()
    .min(1)
    .transform((value) => value.split(','))
    .pipe(z.array(z.enum(LLM_PROVIDERS)).min(1)),
  MISTRAL_API_KEY: providerSpecific(z.string()),
  GEMINI_API_KEY: providerSpecific(z.string()),
  // Timeout of one Gemini request; Flex requests may queue for up to ~15 minutes
  GEMINI_REQUEST_TIMEOUT_MS: providerSpecific(number),
  // Attempts per Gemini request, including the first; retried on 408/429/5xx (Flex is shed under load)
  GEMINI_RETRY_ATTEMPTS: providerSpecific(number),
  MOCK_TIMEOUT: providerSpecific(number),
});

type Env = z.infer<typeof envSchema>;
type ProviderSpecificKey = {
  [K in keyof Env]: null extends Env[K] ? K : never;
}[keyof Env];

/** The variables each provider needs. */
export const PROVIDER_REQUIREMENTS: Record<(typeof LLM_PROVIDERS)[number], ProviderSpecificKey[]> = {
  mistral: ['MISTRAL_API_KEY'],
  gemini: ['GEMINI_API_KEY', 'GEMINI_REQUEST_TIMEOUT_MS', 'GEMINI_RETRY_ATTEMPTS'],
  mock: ['MOCK_TIMEOUT'],
};

const parsedEnv = envSchema
  .superRefine((data, ctx) => {
    for (const provider of new Set(data.ENABLED_PROVIDERS)) {
      for (const key of PROVIDER_REQUIREMENTS[provider]) {
        if (data[key] === null) {
          ctx.addIssue({ code: 'custom', path: [key], message: `required when ENABLED_PROVIDERS includes ${provider}` });
        }
      }
    }
  })
  .safeParse(process.env);

if (!parsedEnv.success) {
  console.error('❌ Invalid environment variables in LLM service:');
  parsedEnv.error.issues.forEach(issue => {
    console.error(`  - ${issue.path.join('.')}: ${issue.message}`);
  });
  process.exit(1);
}

export const env = parsedEnv.data;

/** A request asked for a provider this service does not serve. */
export class NotConfiguredError extends Error {}

/** The value of a provider-specific variable; every enabled provider has all of its variables. */
export function configured<K extends ProviderSpecificKey>(key: K, provider: string): NonNullable<Env[K]> {
  const value = env[key];
  if (value === null) {
    throw new NotConfiguredError(`LLM provider "${provider}" is not configured in this service: ${key} is not set`);
  }
  return value as NonNullable<Env[K]>;
}
