import type { DefinitionItem, IDefiner } from '../core/IDefiner';
import type { AskLlm, LlmTarget } from '../core/llm_client';
import { LANGUAGE_NAMES, type LanguageCode } from '../types/language';
import {
  DRAFT_PROMPTS,
  DraftAnswerSchema,
  type DraftSense,
  GroupingAnswerSchema,
  groupingPrompt,
  type IdentifiedSense,
  ReviewAnswerSchema,
  RewriteAnswerSchema,
  reviewPrompt,
  rewritePrompt,
} from './sense_prompts';
import { mayMentionWord, mentionsWord } from './word_mentions';

export { CEFR_LEVELS } from './sense_prompts';

/** A meaning is kept when at least this many drafts found it on their own. */
export const MIN_SUPPORT = 2;

/** A meaning the drafts agreed on, with how many of them found it. */
interface AgreedMeaning {
  item: DefinitionItem & { partOfSpeech: string };
  example: string;
  support: number;
}

export interface LLMAdapterOptions {
  llm: LlmTarget;
  ask: AskLlm;
}

/**
 * Definitions written by an LLM in three stages, each request going through `ask`:
 * 1. several drafts list the word's senses independently, each asked a different way;
 * 2. one request groups the drafts' senses by meaning and writes a definition per group;
 *    a meaning found by fewer than MIN_SUPPORT drafts is dropped (made-up senses rarely repeat);
 * 3. a review drops repeats and meanings that do not exist. It cannot drop as made-up a meaning
 *    every draft found, and a repeat must point at an earlier sense that stays.
 * A model asked for "as many senses as possible" pads the list with repeats and inventions;
 * this asks only for real senses and lets agreement between drafts decide which ones are.
 */
export class LLMAdapter implements IDefiner {
  private readonly llm: LlmTarget;
  private readonly ask: AskLlm;

  constructor(options: LLMAdapterOptions) {
    this.llm = options.llm;
    this.ask = options.ask;
  }

  async define(text: string, language: LanguageCode): Promise<DefinitionItem[]> {
    return this.defineWord(text, language);
  }

  /** Words are defined independently and at once; the LLM queue decides how many requests run in parallel. */
  async defineBatch(texts: string[], language: LanguageCode): Promise<DefinitionItem[][]> {
    return Promise.all(texts.map((text) => this.defineWord(text, language)));
  }

  private async defineWord(word: string, languageCode: LanguageCode): Promise<DefinitionItem[]> {
    const language = LANGUAGE_NAMES[languageCode];
    const drafts = await Promise.all(
      DRAFT_PROMPTS.map((prompt) => this.ask(DraftAnswerSchema, prompt(word, language), this.llm))
    );
    const agreed = await this.agree(word, language, drafts.map((draft) => draft.senses));
    if (agreed.length === 0) return [];
    const reviewed = await this.review(word, language, agreed);
    return this.withoutWord(word, languageCode, reviewed);
  }

  /**
   * Definitions that may contain the word go to the LLM, which rewrites the ones that really do;
   * a definition that still plainly contains the word afterwards is dropped.
   */
  private async withoutWord(word: string, languageCode: LanguageCode, items: DefinitionItem[]): Promise<DefinitionItem[]> {
    const suspects = items.flatMap((item, i) => (mayMentionWord(item.text, word, languageCode) ? [i] : []));
    const texts = items.map((item) => item.text);
    if (suspects.length > 0) {
      const { definitions } = await this.ask(
        RewriteAnswerSchema,
        rewritePrompt(word, LANGUAGE_NAMES[languageCode], suspects.map((i) => items[i].text)),
        this.llm
      );
      for (const answer of definitions) {
        const target = suspects[answer.index - 1];
        if (target !== undefined && answer.containsWord && answer.text.trim() !== '') texts[target] = answer.text;
      }
    }
    return items
      .map((item, i) => ({ ...item, text: texts[i] }))
      .filter((item) => !mentionsWord(item.text, word, languageCode));
  }

  private async agree(word: string, language: string, drafts: DraftSense[][]): Promise<AgreedMeaning[]> {
    // Ids are the draft letter and the sense number: A1, A2, ..., B1, ...
    const senses: Array<IdentifiedSense & { draft: number }> = drafts.flatMap((draft, d) =>
      draft.map((sense, s) => ({ ...sense, id: `${String.fromCharCode(65 + d)}${s + 1}`, draft: d }))
    );
    if (senses.length === 0) return [];

    const { meanings } = await this.ask(
      GroupingAnswerSchema,
      groupingPrompt(word, language, drafts.length, senses),
      this.llm
    );

    const byId = new Map(senses.map((sense) => [sense.id, sense]));
    const grouped = new Set<string>();
    const agreed: AgreedMeaning[] = [];
    for (const meaning of meanings) {
      // An id the drafts do not have, or one already counted in an earlier group, backs nothing
      const members = meaning.members.flatMap((id) => {
        const sense = byId.get(id);
        if (!sense || grouped.has(id)) return [];
        grouped.add(id);
        return [sense];
      });
      const support = new Set(members.map((sense) => sense.draft)).size;
      // Strict decoding cannot forbid an empty string (providers ignore minLength)
      if (support < MIN_SUPPORT || meaning.text.trim() === '') continue;
      agreed.push({
        item: { text: meaning.text, partOfSpeech: meaning.partOfSpeech, tags: meaning.tags, levels: meaning.levels },
        example: members[0].example,
        support,
      });
    }
    return agreed;
  }

  private async review(word: string, language: string, agreed: AgreedMeaning[]): Promise<DefinitionItem[]> {
    const { reviews } = await this.ask(
      ReviewAnswerSchema,
      reviewPrompt(
        word,
        language,
        agreed.map(({ item, example }) => ({ partOfSpeech: item.partOfSpeech, text: item.text, example }))
      ),
      this.llm
    );
    const verdicts = new Map(reviews.map((review) => [review.index - 1, review]));
    const unanimous = DRAFT_PROMPTS.length;

    const kept: boolean[] = [];
    agreed.forEach((meaning, i) => {
      const review = verdicts.get(i);
      if (review?.verdict === 'duplicate') {
        const original = review.duplicateOf === null ? -1 : review.duplicateOf - 1;
        kept.push(!(original >= 0 && original < i && kept[original]));
      } else if (review?.verdict === 'wrong') {
        kept.push(meaning.support >= unanimous);
      } else {
        kept.push(true);
      }
    });
    return agreed.filter((_, i) => kept[i]).map(({ item }) => item);
  }
}
