import { z } from 'zod';
import type { LanguageCode } from '../types/language';
import { env } from './env';
import type { LlmTarget } from './llm_client';

/**
 * Typed client of the Translator service:
 * POST `{ sourceLanguage, targetLanguage, texts, translatorApp, llm }` → `{ translations }`.
 */

export const TRANSLATOR_APPS = ['googletranslate', 'mock', 'laratranslate', 'llm', 'mistral', 'gemini'] as const;
export type TranslatorApp = (typeof TRANSLATOR_APPS)[number];

export interface TranslatorCall {
  app: TranslatorApp;
  /** The LLM the Translator uses for this request; null = the Translator's own env LLM. */
  llm: LlmTarget | null;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** One translation per text, in the order of `texts`. */
export async function translateTexts(options: {
  texts: string[];
  sourceLanguage: LanguageCode;
  targetLanguage: LanguageCode;
  translator: TranslatorCall;
}): Promise<string[]> {
  const { texts, sourceLanguage, targetLanguage, translator } = options;
  let response: Response;
  try {
    response = await fetch(env.TRANSLATOR_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sourceLanguage, targetLanguage, texts, translatorApp: translator.app, llm: translator.llm }),
    });
  } catch (err: unknown) {
    throw new Error(
      `Failed to connect to Translator service at ${env.TRANSLATOR_API_URL}: ${getErrorMessage(err)}. Please verify that the Translator service is running and accessible.`
    );
  }
  if (!response.ok) {
    throw new Error(`Translator API error (${response.status}): ${await response.text()}`);
  }
  const { translations } = z.strictObject({ translations: z.array(z.string()) }).parse(await response.json());
  if (translations.length !== texts.length) {
    throw new Error(
      `Translator API returned mismatched translations count: expected ${texts.length}, got ${translations.length}`
    );
  }
  return translations;
}
