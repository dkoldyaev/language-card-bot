import { afterEach, describe, expect, it, vi } from 'vitest';

// Empty values count as "not set", and dotenv does not replace variables that already exist,
// so these cases do not depend on the local .env file.
const NOTHING_PROVIDER_SPECIFIC = {
  MISTRAL_API_KEY: '',
  GEMINI_API_KEY: '',
  GEMINI_REQUEST_TIMEOUT_MS: '',
  GEMINI_RETRY_ATTEMPTS: '',
  MOCK_TIMEOUT: '',
};

async function load(vars: Record<string, string>) {
  vi.resetModules();
  for (const [name, value] of Object.entries({ ...NOTHING_PROVIDER_SPECIFIC, ...vars })) {
    vi.stubEnv(name, value);
  }
  const exit = vi.spyOn(process, 'exit').mockImplementation((() => {
    throw new Error('process.exit');
  }) as never);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    return { factory: (await import('./LLMProviderFactory')).LLMProviderFactory, exit };
  } catch {
    return { factory: null, exit };
  }
}

describe('llm env', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('starts with only mock enabled without any API key', async () => {
    const { factory } = await load({ ENABLED_PROVIDERS: 'mock', MOCK_TIMEOUT: '0' });
    expect(factory).not.toBeNull();
  });

  it('refuses to start with gemini enabled but no Gemini settings', async () => {
    const { factory, exit } = await load({ ENABLED_PROVIDERS: 'mistral,gemini', MISTRAL_API_KEY: 'k' });
    expect(factory).toBeNull();
    expect(exit).toHaveBeenCalledWith(1);
  });

  it('refuses to start with an unknown provider in the list', async () => {
    const { factory } = await load({ ENABLED_PROVIDERS: 'mock,openai', MOCK_TIMEOUT: '0' });
    expect(factory).toBeNull();
  });

  it('refuses requests for a provider that is not enabled', async () => {
    const { factory } = await load({ ENABLED_PROVIDERS: 'mock', MOCK_TIMEOUT: '0' });
    expect(() => factory?.getProvider('gemini')).toThrow(
      'LLM provider "gemini" is not enabled in this service (ENABLED_PROVIDERS=mock)',
    );
  });
});
