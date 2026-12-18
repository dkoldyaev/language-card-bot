import { z } from 'zod';

/**
 * Prompts and answer schemas of the LLM definer's stages (see LLMAdapter):
 * 1. drafts — independent lists of the word's senses, each asked a different way;
 * 2. grouping — the senses of all drafts grouped by meaning, one definition written per group;
 * 3. review — a check of the agreed senses for repeats and made-up meanings;
 * 4. rewrite — definitions that name the word itself are written again without it.
 */

export const CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;

export const DraftAnswerSchema = z.strictObject({
  senses: z.array(
    z.strictObject({
      partOfSpeech: z.string(),
      meaning: z.string().describe('Short explanation of the sense, in English'),
      example: z.string().describe('Short natural sentence in the word’s own language that uses the word in this sense'),
    })
  ),
});
export type DraftSense = z.infer<typeof DraftAnswerSchema>['senses'][number];

const DRAFT_RULES = `Only senses that really exist for this exact word; never invent or guess. A meaning of a compound or fixed phrase in which the word is just one part, or of a similar-looking word, does not count. Do not list the same meaning twice in other words or under another domain label. Leave out obsolete senses and senses known only to specialists. If the word does not exist in this language, return no senses.
For each sense give "partOfSpeech", "meaning" (a short explanation in English) and "example" (one short natural sentence in the word's own language using the word in this sense).`;

/**
 * Each draft asks for the senses from a different angle, so the drafts make different mistakes:
 * a made-up sense rarely turns up in two of them, while real senses do.
 */
export const DRAFT_PROMPTS: Array<(word: string, language: string) => string> = [
  (word, language) => `You are a lexicographer. List the senses of the ${language} word "${word}" the way a good monolingual learner's dictionary does: every established everyday, figurative, informal and widely known specialised sense, for each part of speech, most common first. A word with many senses gets many; a word with one sense gets one.
${DRAFT_RULES}`,
  (word, language) => `Think of the ${language} word "${word}". First decide which parts of speech it really has. Then, for each part of speech, list the distinct meanings a native speaker would recognise in everyday life, in the news and in books.
${DRAFT_RULES}`,
  (word, language) => `A learner of ${language} asks a native-speaker teacher: "What can '${word}' mean?" The teacher answers with every distinct meaning the learner may meet in real texts and conversation, including figurative and informal ones, from the most frequent to the least.
${DRAFT_RULES}`,
];

export const GroupingAnswerSchema = z.strictObject({
  meanings: z.array(
    z.strictObject({
      members: z.array(z.string()).describe('Ids of the draft senses with this meaning'),
      partOfSpeech: z.string(),
      text: z.string().describe('The definition, in the word’s language, without the word itself'),
      tags: z.array(z.string()),
      levels: z.array(z.enum(CEFR_LEVELS)),
    })
  ),
});

export interface IdentifiedSense extends DraftSense {
  id: string;
}

export function groupingPrompt(word: string, language: string, draftCount: number, senses: IdentifiedSense[]): string {
  const listing = senses.map((s) => `${s.id} (${s.partOfSpeech}) ${s.meaning} | e.g. ${s.example}`).join('\n');
  return `${draftCount} dictionary drafts were written independently for the ${language} word "${word}". Their senses are listed below with ids; the letter of an id is its draft.

${listing}

Group the senses by meaning: two senses go in the same group when they describe the same meaning of "${word}", even if worded differently or with different detail. Senses with different meanings go in different groups, even if related. Every id goes in exactly one group; a sense that matches no other is a group of its own. List the groups from the most common meaning to the least common.

For each group give:
- "members": the ids in the group.
- "partOfSpeech": noun, verb, adjective, adverb, phrasal verb, idiom, etc.
- "text": one definition of the meaning written in ${language}, explaining it by description, context and function, as a learner's dictionary would. It must not contain "${word}" or any form of it.
- "tags": usage or domain labels ("informal", "figurative", "technical", "regional", ...), or an empty array.
- "levels": the CEFR levels (A1-C2) at which a learner typically meets this meaning; one or two levels.`;
}

export const ReviewAnswerSchema = z.strictObject({
  reviews: z.array(
    z.strictObject({
      index: z.int(),
      reasoning: z.string(),
      verdict: z.enum(['keep', 'duplicate', 'wrong']),
      duplicateOf: z.int().nullable(),
    })
  ),
});

export interface SenseToReview {
  partOfSpeech: string;
  text: string;
  example: string;
}

export function reviewPrompt(word: string, language: string, senses: SenseToReview[]): string {
  const listing = senses
    .map((s, i) => `[${i + 1}] (${s.partOfSpeech}) ${s.text}\n    Example: ${s.example}`)
    .join('\n');
  return `You are checking the sense list of the ${language} word "${word}" in a learner's dictionary. Several independent drafts already agreed on each of these senses, so most of them are right. Find only clear errors:
- "duplicate": the sense says the same thing as an EARLIER sense in the list, only worded differently, so a learner would learn nothing new from it. Set "duplicateOf" to that earlier index. Not duplicates: a general meaning and a specific meaning that dictionaries list separately (e.g. "piece of something" and "coin"), a physical meaning and its figurative use, a noun and a verb.
- "wrong": you are sure native speakers never use "${word}" in this meaning: it is made up, or it belongs to a different word. Regional, informal and less common meanings are real, not wrong.
- "keep": everything else. When unsure, keep.
"duplicateOf" is null unless the verdict is "duplicate". Write a short "reasoning" before each verdict.

Senses:
${listing}`;
}

export const RewriteAnswerSchema = z.strictObject({
  definitions: z.array(
    z.strictObject({
      index: z.int(),
      containsWord: z.boolean(),
      text: z.string().describe('The definition without the word; unchanged when it did not contain the word'),
    })
  ),
});

export function rewritePrompt(word: string, language: string, definitions: string[]): string {
  const listing = definitions.map((text, i) => `[${i + 1}] ${text}`).join('\n');
  return `These are definitions of the ${language} word "${word}" for vocabulary flashcards: the learner reads a definition and must guess the word, so a definition must never contain the word itself.

For each definition, decide whether it contains "${word}" or any form of it: an inflected form, plural, a word derived from it, or a compound that contains it (e.g. for "apple": "apples", "crab apple", "apple tree").
- If it does, set "containsWord" to true and write "text" anew in ${language}: the same meaning, explained by description, context and function, without "${word}" or any form of it. Where the meaning was explained by naming the word (e.g. "a kind of apple"), describe the thing itself instead.
- If it does not, set "containsWord" to false and copy the definition unchanged into "text".
Return every definition with its index.

Definitions:
${listing}`;
}
