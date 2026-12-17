import { afterEach, describe, expect, it, vi } from 'vitest';

// Empty values count as "not set", and dotenv does not replace variables that already exist,
// so these cases do not depend on the local .env file.
const NOTHING_APP_SPECIFIC = {
  GOOGLE_TRANSLATE_API_KEY: '',
  LARA_ACCESS_KEY_ID: '',
  LARA_ACCESS_KEY_SECRET: '',
  LLM_SERVICE_URL: '',
  LLM_PROVIDER: '',
  LLM_MODEL: '',
  MOCK_TIMEOUT: '',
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

describe('translator env', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('starts as mock without any API key', async () => {
    const { module } = await loadEnv({ APP_TYPE: 'mock', MOCK_TIMEOUT: '0' });
    expect(module?.env.GOOGLE_TRANSLATE_API_KEY).toBeNull();
    expect(module?.env.MOCK_TIMEOUT).toBe(0);
  });

  it('refuses to start as googletranslate without its key', async () => {
    const { module, exit } = await loadEnv({ APP_TYPE: 'googletranslate' });
    expect(module).toBeNull();
    expect(exit).toHaveBeenCalledWith(1);
  });

  it('refuses to start as laratranslate with only one of its two keys', async () => {
    const { module } = await loadEnv({ APP_TYPE: 'laratranslate', LARA_ACCESS_KEY_ID: 'id' });
    expect(module).toBeNull();
  });

  it('starts as gemini without LLM_PROVIDER, which only the llm app needs', async () => {
    const { module } = await loadEnv({ APP_TYPE: 'gemini', LLM_SERVICE_URL: 'http://llm', LLM_MODEL: 'm' });
    expect(module?.env.LLM_PROVIDER).toBeNull();
  });

  it('names the missing variable when a request asks for an app that is not set up', async () => {
    const { module } = await loadEnv({ APP_TYPE: 'mock', MOCK_TIMEOUT: '0' });
    expect(() => module?.configured('GOOGLE_TRANSLATE_API_KEY', 'googletranslate')).toThrow(
      'Translator app "googletranslate" is not configured in this service: GOOGLE_TRANSLATE_API_KEY is not set',
    );
  });
});
