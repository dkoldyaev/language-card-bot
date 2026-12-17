import { afterEach, describe, expect, it, vi } from 'vitest';

// Empty values count as "not set", and dotenv does not replace variables that already exist,
// so these cases do not depend on the local .env file.
const NOTHING_PROVIDER_SPECIFIC = {
  MOCK_TIMEOUT: '',
  UNSPLASH_ACCESS_KEY: '',
  PEXELS_API_KEY: '',
  PIXABAY_API_KEY: '',
  WIKIMEDIA_USER_AGENT: '',
};

async function loadEnv(vars: Record<string, string>) {
  vi.resetModules();
  for (const [name, value] of Object.entries({ ...NOTHING_PROVIDER_SPECIFIC, ...vars })) {
    vi.stubEnv(name, value);
  }
  const exit = vi.spyOn(process, 'exit').mockImplementation((() => {
    throw new Error('process.exit');
  }) as never);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    return { module: await import('./env'), exit };
  } catch {
    return { module: null, exit };
  }
}

describe('image generator env', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('starts with wikimedia with only its user agent', async () => {
    const { module } = await loadEnv({ IMAGE_GENERATOR_PROVIDER: 'wikimedia', WIKIMEDIA_USER_AGENT: 'Test/1.0' });
    expect(module?.env.UNSPLASH_ACCESS_KEY).toBeNull();
  });

  it('refuses to start with pexels without its key', async () => {
    const { module, exit } = await loadEnv({ IMAGE_GENERATOR_PROVIDER: 'pexels', UNSPLASH_ACCESS_KEY: 'other' });
    expect(module).toBeNull();
    expect(exit).toHaveBeenCalledWith(1);
  });

  it('names the missing variable when a request asks for a provider that is not set up', async () => {
    const { module } = await loadEnv({ IMAGE_GENERATOR_PROVIDER: 'mock', MOCK_TIMEOUT: '0' });
    expect(() => module?.configured('PIXABAY_API_KEY', 'pixabay')).toThrow(
      'Image provider "pixabay" is not configured in this service: PIXABAY_API_KEY is not set',
    );
  });
});
