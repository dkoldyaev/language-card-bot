import { FreeDictionaryDefiner, type FreeDictionaryDefinerOptions } from '../adapters/FreeDictionaryDefiner';
import { LLMAdapter } from '../adapters/LLMAdapter';
import { MockDefiner } from '../adapters/MockDefiner';
import { env } from './env';
import type { DefinerAppType, IDefiner, LlmOverride } from './IDefiner';

/** The FreeDictionary definer configured from env; `llm`, when not null, replaces the env LLM. */
export function freeDictionaryOptions(llm: LlmOverride | null): FreeDictionaryDefinerOptions {
  return {
    translatorApiUrl: env.TRANSLATOR_API_URL,
    translatorAppType: env.TRANSLATOR_APP_TYPE,
    llmServiceUrl: env.LLM_SERVICE_URL,
    llmProvider: llm ? llm.provider : env.LLM_PROVIDER,
    llmModel: llm ? llm.model : env.LLM_MODEL,
    translatorLlm: llm,
  };
}

export const DefinerFactory = {
  /** `llm`, when not null, replaces the env LLM for every LLM call the definer makes. */
  getDefiner(definerApp: DefinerAppType, llm: LlmOverride | null): IDefiner {
    if (llm && (definerApp === 'mistral' || definerApp === 'gemini' || definerApp === 'llm')) {
      return new LLMAdapter({ provider: llm.provider, model: llm.model, llmServiceUrl: env.LLM_SERVICE_URL });
    }
    switch (definerApp) {
      case 'mistral':
        return new LLMAdapter({ provider: 'mistral', model: env.LLM_MODEL, llmServiceUrl: env.LLM_SERVICE_URL });
      case 'gemini':
        return new LLMAdapter({ provider: 'gemini', model: env.LLM_MODEL, llmServiceUrl: env.LLM_SERVICE_URL });
      case 'llm':
        return new LLMAdapter({ provider: env.LLM_PROVIDER, model: env.LLM_MODEL, llmServiceUrl: env.LLM_SERVICE_URL });
      case 'freedictionary':
        return new FreeDictionaryDefiner(freeDictionaryOptions(llm));
      case 'mock':
        return new MockDefiner();
    }
  },
};
