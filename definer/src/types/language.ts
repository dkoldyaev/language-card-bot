import { z } from 'zod';

export const SUPPORTED_LANGUAGES = [
  'en',
  'ru',
  'es',
  'de',
  'fr',
  'it',
  'pt',
  'zh',
  'ja',
  'tr',
  'uk',
] as const;

export const LanguageCodeSchema = z.enum(SUPPORTED_LANGUAGES);
export type LanguageCode = z.infer<typeof LanguageCodeSchema>;

/** English names of the languages, for prompts: models follow a language name better than its code. */
export const LANGUAGE_NAMES: Record<LanguageCode, string> = {
  en: 'English',
  ru: 'Russian',
  es: 'Spanish',
  de: 'German',
  fr: 'French',
  it: 'Italian',
  pt: 'Portuguese',
  zh: 'Chinese',
  ja: 'Japanese',
  tr: 'Turkish',
  uk: 'Ukrainian',
};
