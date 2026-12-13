import { getInitialBaseLanguage } from '../i18n/helpers';
import { type LanguageCode, SUPPORTED_LANGUAGES } from '../i18n/types';

/** Most learners study English; English speakers get the next most popular choice. */
const PREFERRED_TARGETS: LanguageCode[] = ['en', 'es', 'de', 'fr'];

/**
 * The language pair for a brand-new user's first dictionary, so they can add words without
 * any setup: their own language is the interface language (or a saved choice), and the
 * language to learn is a popular one that differs from it. Both can be changed later.
 */
export function defaultLanguagePair(
  locale: LanguageCode,
  supported: readonly LanguageCode[] = SUPPORTED_LANGUAGES
): { baseLanguage: LanguageCode; targetLanguage: LanguageCode } | null {
  const baseLanguage = getInitialBaseLanguage(locale);
  const targetLanguage = [...PREFERRED_TARGETS, ...supported].find(
    (language) => language !== baseLanguage && supported.includes(language)
  );
  return targetLanguage ? { baseLanguage, targetLanguage } : null;
}
