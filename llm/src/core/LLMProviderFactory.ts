import { GeminiProvider } from '../providers/GeminiProvider';
import { MistralProvider } from '../providers/MistralProvider';
import { MockProvider } from '../providers/MockProvider';
import { configured, env, NotConfiguredError } from './env';
import type { ILLMProvider, LLMProviderType } from './ILLMProvider';

export const LLMProviderFactory = {
  /** Throws NotConfiguredError for a provider that is not in ENABLED_PROVIDERS. */
  getProvider(provider: LLMProviderType): ILLMProvider {
    if (!env.ENABLED_PROVIDERS.includes(provider)) {
      throw new NotConfiguredError(
        `LLM provider "${provider}" is not enabled in this service (ENABLED_PROVIDERS=${env.ENABLED_PROVIDERS.join(',')})`,
      );
    }
    switch (provider) {
      case 'mistral':
        return new MistralProvider(configured('MISTRAL_API_KEY', provider));
      case 'gemini':
        return new GeminiProvider({
          apiKey: configured('GEMINI_API_KEY', provider),
          requestTimeoutMs: configured('GEMINI_REQUEST_TIMEOUT_MS', provider),
          retryAttempts: configured('GEMINI_RETRY_ATTEMPTS', provider),
        });
      case 'mock':
        return new MockProvider(configured('MOCK_TIMEOUT', provider));
    }
  },
};
