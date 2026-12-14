import { FreeDictionaryDefiner } from '../adapters/FreeDictionaryDefiner';
import { LLMAdapter } from '../adapters/LLMAdapter';
import { MockDefiner } from '../adapters/MockDefiner';
import { env } from './env';
import type { DefinerAppType, IDefiner, LlmOverride } from './IDefiner';

export const DefinerFactory = {
  /** `llm`, when given, replaces the env LLM for every LLM call the definer makes. */
  getDefiner(definerApp: DefinerAppType, llm?: LlmOverride): IDefiner {
    if (llm && (definerApp === 'mistral' || definerApp === 'gemini' || definerApp === 'llm')) {
      return new LLMAdapter({ provider: llm.provider, model: llm.model });
    }
    switch (definerApp) {
      case 'mistral':
        return new LLMAdapter({ provider: 'mistral', model: env.LLM_MODEL });
      case 'gemini':
        return new LLMAdapter({ provider: 'gemini', model: env.LLM_MODEL });
      case 'llm':
        return new LLMAdapter({ provider: env.LLM_PROVIDER, model: env.LLM_MODEL });
      case 'freedictionary':
        return new FreeDictionaryDefiner(
          llm ? { llmProvider: llm.provider, llmModel: llm.model, translatorLlm: llm } : undefined
        );
      case 'mock':
        return new MockDefiner();
      default:
        return new MockDefiner();
    }
  },
};
