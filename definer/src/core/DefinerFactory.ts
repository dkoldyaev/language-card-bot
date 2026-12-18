import { FreeDictionaryDefiner, type FreeDictionaryDefinerOptions } from '../adapters/FreeDictionaryDefiner';
import { LLMAdapter } from '../adapters/LLMAdapter';
import { MockDefiner } from '../adapters/MockDefiner';
import { configured } from './env';
import type { DefinerAppType, IDefiner, LlmOverride } from './IDefiner';
import { queuedLlm } from './llm_queue';

/** The FreeDictionary definer configured from env; `llm`, when not null, replaces the env LLM. */
export function freeDictionaryOptions(llm: LlmOverride | null): FreeDictionaryDefinerOptions {
  const app = 'freedictionary';
  return {
    translatorApiUrl: configured('TRANSLATOR_API_URL', app),
    translatorAppType: configured('TRANSLATOR_APP_TYPE', app),
    llmProvider: llm ? llm.provider : configured('LLM_PROVIDER', app),
    llmModel: llm ? llm.model : configured('LLM_MODEL', app),
    translatorLlm: llm,
    ask: queuedLlm(configured('LLM_SERVICE_URL', app)),
  };
}

export const DefinerFactory = {
  /**
   * `llm`, when not null, replaces the env LLM for every LLM call the definer makes.
   * Every LLM call goes through the LLM job queue (see llm_queue).
   * Throws NotConfiguredError when the app needs variables this service was not given.
   */
  getDefiner(definerApp: DefinerAppType, llm: LlmOverride | null): IDefiner {
    switch (definerApp) {
      case 'mistral':
      case 'gemini':
      case 'llm': {
        const ask = queuedLlm(configured('LLM_SERVICE_URL', definerApp));
        if (llm) {
          return new LLMAdapter({ llm, ask });
        }
        const provider = definerApp === 'llm' ? configured('LLM_PROVIDER', definerApp) : definerApp;
        return new LLMAdapter({ llm: { provider, model: configured('LLM_MODEL', definerApp) }, ask });
      }
      case 'freedictionary':
        return new FreeDictionaryDefiner(freeDictionaryOptions(llm));
      case 'mock':
        return new MockDefiner(configured('MOCK_TIMEOUT', definerApp));
    }
  },
};
