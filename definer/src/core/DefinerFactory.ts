import { FreeDictionaryDefiner, type FreeDictionaryDefinerOptions } from '../adapters/FreeDictionaryDefiner';
import { LLMAdapter } from '../adapters/LLMAdapter';
import { MockDefiner } from '../adapters/MockDefiner';
import { configured } from './env';
import type { DefinerAppType, IDefiner, LlmMode, LlmOverride } from './IDefiner';
import { batchLlm } from './llm_batch';
import type { AskLlm } from './llm_client';
import { queuedLlm } from './llm_queue';

/**
 * How the definer asks the LLM: standard and flex put each request on the LLM job queue, batch
 * sends them as provider batch jobs and needs the batch variables.
 */
export function askLlm(llmMode: LlmMode, app: string): AskLlm {
  return llmMode === 'batch'
    ? batchLlm(configured('LLM_BATCHES_URL', app), configured('LLM_BATCH_POLL_INTERVAL_MS', app))
    : queuedLlm(configured('LLM_SERVICE_URL', app), llmMode);
}

/** The FreeDictionary definer configured from env; `llm`, when not null, replaces the env LLM. */
export function freeDictionaryOptions(llm: LlmOverride | null, llmMode: LlmMode): FreeDictionaryDefinerOptions {
  const app = 'freedictionary';
  return {
    translatorApiUrl: configured('TRANSLATOR_API_URL', app),
    translatorAppType: configured('TRANSLATOR_APP_TYPE', app),
    llmProvider: llm ? llm.provider : configured('LLM_PROVIDER', app),
    llmModel: llm ? llm.model : configured('LLM_MODEL', app),
    translatorLlm: llm,
    llmMode,
    ask: askLlm(llmMode, app),
  };
}

export const DefinerFactory = {
  /**
   * `llm`, when not null, replaces the env LLM for every LLM call the definer makes; `llmMode`
   * says how it is asked (see askLlm).
   * Throws NotConfiguredError when the app needs variables this service was not given.
   */
  getDefiner(definerApp: DefinerAppType, llm: LlmOverride | null, llmMode: LlmMode): IDefiner {
    switch (definerApp) {
      case 'mistral':
      case 'gemini':
      case 'llm': {
        const ask = askLlm(llmMode, definerApp);
        if (llm) {
          return new LLMAdapter({ llm, ask });
        }
        const provider = definerApp === 'llm' ? configured('LLM_PROVIDER', definerApp) : definerApp;
        return new LLMAdapter({ llm: { provider, model: configured('LLM_MODEL', definerApp) }, ask });
      }
      case 'freedictionary':
        return new FreeDictionaryDefiner(freeDictionaryOptions(llm, llmMode));
      case 'mock':
        return new MockDefiner(configured('MOCK_TIMEOUT', definerApp));
    }
  },
};
