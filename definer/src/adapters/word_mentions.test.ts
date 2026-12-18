import { describe, expect, it } from 'vitest';
import { mayMentionWord, mentionsWord } from './word_mentions';

describe('mentionsWord', () => {
  it('finds the word, its plural and compounds that contain it as a separate word', () => {
    expect(mentionsWord('A fruit similar to the common apple, such as crab apple', 'apple', 'en')).toBe(true);
    expect(mentionsWord('Apples grow on trees', 'apple', 'en')).toBe(true);
    expect(mentionsWord('A round fruit with firm white flesh', 'apple', 'en')).toBe(false);
  });

  it('ignores case and diacritics', () => {
    expect(mentionsWord('Mehrere Schlösser an einer Tür', 'Schloss', 'de')).toBe(true);
    expect(mentionsWord('Une PIECE de théâtre', 'pièce', 'fr')).toBe(true);
  });

  it('finds a short word only with at most one more letter', () => {
    expect(mentionsWord('Two cats on a mat', 'cat', 'en')).toBe(true);
    expect(mentionsWord('An animal that likes to catch mice', 'cat', 'en')).toBe(false);
  });

  it('finds a phrase only as a whole', () => {
    expect(mentionsWord('When planes take off they leave the ground', 'take off', 'en')).toBe(true);
    expect(mentionsWord('To take a coat off', 'take off', 'en')).toBe(false);
  });

  it('checks languages written without spaces by substring', () => {
    expect(mentionsWord('用手打东西', '打', 'zh')).toBe(true);
    expect(mentionsWord('用手击中东西', '打', 'zh')).toBe(false);
  });
});

describe('mayMentionWord', () => {
  it('suspects forms with another ending in inflected languages', () => {
    expect(mayMentionWord('Причёска из длинной косы', 'коса', 'ru')).toBe(true);
    expect(mayMentionWord('Открыть замок ключом', 'ключ', 'ru')).toBe(true);
    expect(mentionsWord('Причёска из длинной косы', 'коса', 'ru')).toBe(false);
  });

  it('does not suspect unrelated words', () => {
    expect(mayMentionWord('A round fruit with firm white flesh', 'apple', 'en')).toBe(false);
    expect(mayMentionWord('Asiento largo para varias personas', 'banco', 'es')).toBe(false);
  });
});
