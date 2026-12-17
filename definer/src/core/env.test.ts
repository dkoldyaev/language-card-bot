import { afterEach, describe, expect, it, vi } from 'vitest';

// Empty values count as "not set", and dotenv does not replace variables that already exist,
// so these cases do not depend on the local .env file.
const NOTHING_APP_SPECIFIC = {
  LLM_SERVICE_URL: '',
  LLM_PROVIDER: '',
  LLM_MODEL: '',
  MOCK_TIMEOUT: '',
  TRANSLATOR_API_URL: '',
  TRANSLATOR_APP_TYPE: '',
};

async function loadEnv(vars: Record<string, string>) {
  vi.resetModules();
  for (const [name, value] of Object.entries({ ...NOTHING_APP_SPECIFIC, ...vars })) {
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

describe('definer env', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('starts as mock without LLM or Translator settings', async () => {
    const { module } = await loadEnv({ DEFINER_APP_TYPE: 'mock', MOCK_TIMEOUT: '0' });
    expect(module?.env.LLM_SERVICE_URL).toBeNull();
    expect(module?.env.TRANSLATOR_API_URL).toBeNull();
  });

  it('refuses to start as freedictionary without the Translator', async () => {
    const { module, exit } = await loadEnv({
      DEFINER_APP_TYPE: 'freedictionary',
      LLM_SERVICE_URL: 'http://llm',
      LLM_PROVIDER: 'mock',
      LLM_MODEL: 'm',
    });
    expect(module).toBeNull();
    expect(exit).toHaveBeenCalledWith(1);
  });

  it('starts as mistral without LLM_PROVIDER, which only the llm app needs', async () => {
    const { module } = await loadEnv({ DEFINER_APP_TYPE: 'mistral', LLM_SERVICE_URL: 'http://llm', LLM_MODEL: 'm' });
    expect(module?.env.LLM_PROVIDER).toBeNull();
  });

  it('names the missing variable when a request asks for an app that is not set up', async () => {
    const { module } = await loadEnv({ DEFINER_APP_TYPE: 'mock', MOCK_TIMEOUT: '0' });
    expect(() => module?.configured('LLM_SERVICE_URL', 'gemini')).toThrow(
      'Definer app "gemini" is not configured in this service: LLM_SERVICE_URL is not set',
    );
  });
});
