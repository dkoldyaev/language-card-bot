import { beforeEach, describe, expect, it } from 'vitest';
import { defaultLanguagePair } from './defaultLanguages';

describe('defaultLanguagePair', () => {
  beforeEach(() => {
    // biome-ignore lint/suspicious/noDocumentCookie: resetting the saved native language between tests
    document.cookie = 'native_language=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
  });

  it('teaches English to someone using the app in another language', () => {
    expect(defaultLanguagePair('ru', ['en', 'ru', 'es'])).toEqual({ baseLanguage: 'ru', targetLanguage: 'en' });
  });

  it('teaches Spanish to someone using the app in English', () => {
    expect(defaultLanguagePair('en', ['en', 'ru', 'es'])).toEqual({ baseLanguage: 'en', targetLanguage: 'es' });
  });

  it('falls back to any other supported language', () => {
    expect(defaultLanguagePair('en', ['en', 'ja'])).toEqual({ baseLanguage: 'en', targetLanguage: 'ja' });
  });

  it('returns null when there is nothing else to learn', () => {
    expect(defaultLanguagePair('en', ['en'])).toBeNull();
  });
});
