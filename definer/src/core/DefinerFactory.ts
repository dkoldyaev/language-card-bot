import { FreeDictionaryDefiner, type FreeDictionaryDefinerOptions } from '../adapters/FreeDictionaryDefiner';
import { LLMAdapter } from '../adapters/LLMAdapter';
import { MockDefiner } from '../adapters/MockDefiner';
import { configured } from './env';
import type { DefinerAppType, IDefiner, LlmOverride } from './IDefiner';

/** The FreeDictionary definer configured from env; `llm`, when not null, replaces the env LLM. */
export function freeDictionaryOptions(llm: LlmOverride | null): FreeDictionaryDefinerOptions {
  const app = 'freedictionary';
  return {
    translatorApiUrl: configured('TRANSLATOR_API_URL', app),
    translatorAppType: configured('TRANSLATOR_APP_TYPE', app),
    llmServiceUrl: configured('LLM_SERVICE_URL', app),
    llmProvider: llm ? llm.provider : configured('LLM_PROVIDER', app),
    llmModel: llm ? llm.model : configured('LLM_MODEL', app),
    translatorLlm: llm,
  };
}

export const DefinerFactory = {
  /**
   * `llm`, when not null, replaces the env LLM for every LLM call the definer makes.
   * Throws NotConfiguredError when the app needs variables this service was not given.
   */
  getDefiner(definerApp: DefinerAppType, llm: LlmOverride | null): IDefiner {
    switch (definerApp) {
      case 'mistral':
      case 'gemini':
      case 'llm': {
        const llmServiceUrl = configured('LLM_SERVICE_URL', definerApp);
        if (llm) {
          return new LLMAdapter({ provider: llm.provider, model: llm.model, llmServiceUrl });
        }
        const provider = definerApp === 'llm' ? configured('LLM_PROVIDER', definerApp) : definerApp;
        return new LLMAdapter({ provider, model: configured('LLM_MODEL', definerApp), llmServiceUrl });
      }
      case 'freedictionary':
        return new FreeDictionaryDefiner(freeDictionaryOptions(llm));
      case 'mock':
        return new MockDefiner(configured('MOCK_TIMEOUT', definerApp));
    }
  },
};
