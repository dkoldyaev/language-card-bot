import type { LanguageCode } from '../types/language';

/**
 * Finds the defined word inside its own definitions. Languages written without spaces are
 * checked by substring; the others by word tokens, lowercased and without diacritics, so
 * "Schloss" is found in "Schlösser" and "apple" in "Apples".
 */

const UNSPACED_LANGUAGES: LanguageCode[] = ['zh', 'ja'];

function normalize(text: string, language: LanguageCode): string {
  return text.toLocaleLowerCase(language).normalize('NFD').replace(/\p{M}/gu, '');
}

function tokens(text: string, language: LanguageCode): string[] {
  return Array.from(normalize(text, language).matchAll(/[\p{L}\p{N}]+/gu), (match) => match[0]);
}

/**
 * How long a prefix a token must share with a word of the target to be a possible form of it:
 * endings change in inflected languages ("коса" → "косы", "ключ" → "ключом").
 */
function stemLength(length: number): number {
  if (length <= 3) return length;
  return Math.max(3, length - (length >= 6 ? 2 : 1));
}

/**
 * Whether the text may contain the word or a form of it. Errs on the side of yes: a hit only
 * sends the definition to the LLM, which decides whether it really does.
 */
export function mayMentionWord(text: string, word: string, language: LanguageCode): boolean {
  if (UNSPACED_LANGUAGES.includes(language)) return normalize(text, language).includes(normalize(word, language));
  const textTokens = tokens(text, language);
  return tokens(word, language).some((target) => {
    const stem = target.slice(0, stemLength(target.length));
    return textTokens.some((token) => token.startsWith(stem));
  });
}

/**
 * Whether the text plainly contains the word: the whole word or phrase, possibly with an ending
 * ("apples", "Schlösser"). Words of up to 3 letters count only with at most one more letter,
 * so "cat" is not found in "catch".
 */
export function mentionsWord(text: string, word: string, language: LanguageCode): boolean {
  if (UNSPACED_LANGUAGES.includes(language)) return normalize(text, language).includes(normalize(word, language));
  const target = tokens(word, language);
  const textTokens = tokens(text, language);
  if (target.length === 0) return false;
  if (target.length > 1) return ` ${textTokens.join(' ')} `.includes(` ${target.join(' ')}`);
  const [single] = target;
  return textTokens.some(
    (token) => token.startsWith(single) && (single.length > 3 || token.length <= single.length + 1)
  );
}
