import dotenv from 'dotenv';
import { z } from 'zod';
import { IMAGE_PROVIDERS } from '../types/image';

dotenv.config();

/**
 * A variable only some image providers need. Unset or empty means "not configured":
 * docker compose passes such variables as `${VAR:-}`, so it cannot leave them out.
 */
function providerSpecific<T extends z.ZodType>(schema: T) {
  return z
    .preprocess((value) => (value === '' ? undefined : value), schema.optional())
    .transform((value) => (value === undefined ? null : value));
}

const envSchema = z.object({
  PORT: z.string().min(1),
  CACHE_URL: z.string().min(1),
  // The provider the Base service asks for; it must be fully configured
  IMAGE_GENERATOR_PROVIDER: z.enum(IMAGE_PROVIDERS),
  MOCK_TIMEOUT: providerSpecific(z.string().regex(/^\d+$/).transform(Number)),
  UNSPLASH_ACCESS_KEY: providerSpecific(z.string()),
  PEXELS_API_KEY: providerSpecific(z.string()),
  PIXABAY_API_KEY: providerSpecific(z.string()),
  WIKIMEDIA_USER_AGENT: providerSpecific(z.string()),
});

type Env = z.infer<typeof envSchema>;
type ProviderSpecificKey = {
  [K in keyof Env]: null extends Env[K] ? K : never;
}[keyof Env];

/** The variable each image provider needs. */
export const PROVIDER_REQUIREMENTS: Record<(typeof IMAGE_PROVIDERS)[number], ProviderSpecificKey> = {
  mock: 'MOCK_TIMEOUT',
  unsplash: 'UNSPLASH_ACCESS_KEY',
  pexels: 'PEXELS_API_KEY',
  pixabay: 'PIXABAY_API_KEY',
  wikimedia: 'WIKIMEDIA_USER_AGENT',
};

const parsedEnv = envSchema
  .superRefine((data, ctx) => {
    const key = PROVIDER_REQUIREMENTS[data.IMAGE_GENERATOR_PROVIDER];
    if (data[key] === null) {
      ctx.addIssue({
        code: 'custom',
        path: [key],
        message: `required when IMAGE_GENERATOR_PROVIDER=${data.IMAGE_GENERATOR_PROVIDER}`,
      });
    }
  })
  .safeParse(process.env);

if (!parsedEnv.success) {
  console.error('❌ Invalid environment variables in Image Generator service:');
  for (const issue of parsedEnv.error.issues) {
    console.error(`  - ${issue.path.join('.')}: ${issue.message}`);
  }
  process.exit(1);
}

export const env = parsedEnv.data;

/** A request asked for an image provider whose variable this service was not given. */
export class NotConfiguredError extends Error {}

/** The value of a provider-specific variable, or NotConfiguredError when the provider asked for is not set up here. */
export function configured<K extends ProviderSpecificKey>(key: K, provider: string): NonNullable<Env[K]> {
  const value = env[key];
  if (value === null) {
    throw new NotConfiguredError(`Image provider "${provider}" is not configured in this service: ${key} is not set`);
  }
  return value as NonNullable<Env[K]>;
}
