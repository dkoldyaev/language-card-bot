import { GoogleTranslator } from '../adapters/GoogleTranslator';
import { LaratranslateTranslator } from '../adapters/LaratranslateTranslator';
import { LLMAdapter } from '../adapters/LLMAdapter';
import { MockTranslator } from '../adapters/MockTranslator';
import { configured } from './env';
import type { ITranslator, LlmOverride, TranslatorAppType } from './ITranslator';

export const TranslatorFactory = {
  /**
   * `llm`, when not null, replaces the env LLM for the LLM-based translator apps.
   * Throws NotConfiguredError when the app needs variables this service was not given.
   */
  getTranslator(translatorApp: TranslatorAppType, llm: LlmOverride | null): ITranslator {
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
        const llmServiceUrl = configured('LLM_SERVICE_URL', translatorApp);
        if (llm) {
          return new LLMAdapter({ provider: llm.provider, model: llm.model, llmServiceUrl });
        }
        const provider = translatorApp === 'llm' ? configured('LLM_PROVIDER', translatorApp) : translatorApp;
        return new LLMAdapter({ provider, model: configured('LLM_MODEL', translatorApp), llmServiceUrl });
      }
    }
  },
};
