import { GoogleTranslator } from '../adapters/GoogleTranslator';
import { LaratranslateTranslator } from '../adapters/LaratranslateTranslator';
import { LLMAdapter } from '../adapters/LLMAdapter';
import { MockTranslator } from '../adapters/MockTranslator';
import { configured } from './env';
import type { ITranslator, LlmMode, LlmOverride, TranslatorAppType } from './ITranslator';
import { batchLlm } from './llm_batch';
import { type AskLlm, directLlm } from './llm_client';

/** How the LLM-based apps ask the LLM in the given mode; batch mode needs the batch variables. */
export function askLlm(llmMode: LlmMode, app: string): AskLlm {
  return llmMode === 'batch'
    ? batchLlm(configured('LLM_BATCHES_URL', app), configured('LLM_BATCH_POLL_INTERVAL_MS', app))
    : directLlm(configured('LLM_SERVICE_URL', app), llmMode);
}

export const TranslatorFactory = {
  /**
   * `llm`, when not null, replaces the env LLM for the LLM-based translator apps; `llmMode`
   * says how they ask it (the other apps use no LLM).
   * Throws NotConfiguredError when the app needs variables this service was not given.
   */
  getTranslator(translatorApp: TranslatorAppType, llm: LlmOverride | null, llmMode: LlmMode): ITranslator {
    switch (translatorApp) {
      case 'googletranslate':
        return new GoogleTranslator(configured('GOOGLE_TRANSLATE_API_KEY', translatorApp));
      case 'mock':
        return new MockTranslator(configured('MOCK_TIMEOUT', translatorApp));
      case 'laratranslate':
        return new LaratranslateTranslator(
          configured('LARA_ACCESS_KEY_ID', translatorApp),
          configured('LARA_ACCESS_KEY_SECRET', translatorApp),
        );
      case 'mistral':
      case 'gemini':
      case 'llm': {
        const ask = askLlm(llmMode, translatorApp);
        if (llm) {
          return new LLMAdapter({ llm, ask });
        }
        const provider = translatorApp === 'llm' ? configured('LLM_PROVIDER', translatorApp) : translatorApp;
        return new LLMAdapter({ llm: { provider, model: configured('LLM_MODEL', translatorApp) }, ask });
      }
    }
  },
};
