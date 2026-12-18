import { z } from 'zod';
import type { env } from '../../core/env';
import { generateStructuredInBatch } from '../../core/llm_batch';
import { generateStructured, type LlmMode, type LlmRequest, toStrictJsonSchema } from '../../core/llm_client';
import { prisma } from '../../prisma';
import type { GeneratedImage } from './image.type';

/**
 * Pictures for flashcards, chosen by the LLM in passes over whole batches of meanings:
 * 1. the writer says what kind of photo shows each meaning (an object or a scene) and writes
 *    the searches for it;
 * 2. the check keeps only searches whose results would show that meaning and not another
 *    meaning of the same word;
 * 3. after the search, the review reads what the image bank says each found photo shows (its
 *    tags or caption) and keeps the photos that fit; as a critic it writes new searches for
 *    a meaning none of whose photos fit.
 * Every pass sees all known meanings of each word, so "bank" (money) and "bank" (river) get
 * searches and photos that cannot be taken for each other. The code never builds or rewrites a
 * search: it only drops ones the image-generator would reject.
 */

/** How the searches are written. */
export interface QuerySettings {
  /** Words per search. Stock sites match each word on its own, so every extra word adds noise. */
  maxWords: number;
  /** Searches per meaning. */
  maxQueries: number;
  /** Whether actions, feelings and qualities get a photo of a typical scene, or none. */
  scenes: boolean;
}

/** How found photos are reviewed. */
export interface ReviewSettings {
  /** Photos kept per meaning. */
  maxImages: number;
  /** Whether the review may write new searches for a meaning none of whose photos fit. */
  retry: boolean;
}

export const QUERY_SETTINGS: QuerySettings = { maxWords: 3, maxQueries: 2, scenes: true };
export const REVIEW_SETTINGS: ReviewSettings = { maxImages: 3, retry: true };
/** Photos asked for per search: the review picks the fitting ones among them. */
export const CANDIDATES_PER_QUERY = 10;
/** Searches made for a meaning in all: the first round and the critic's retries. */
export const MAX_SEARCH_ROUNDS = 2;

export const PHOTO_KINDS = ['object', 'scene', 'none'] as const;
/** object: a thing, animal, plant, place or food; scene: a typical situation showing an action or quality; none: no photo shows it. */
export type PhotoKind = (typeof PHOTO_KINDS)[number];

/** The key a query's pictures are saved under, so the same search is made once. */
export function normalizeQuery(query: string): string {
  return query.trim().toLowerCase();
}

/**
 * The model's queries as written, without the ones the image-generator would reject, longer ones
 * and repeats.
 */
export function keepSearchableQueries(queries: string[], settings: Pick<QuerySettings, 'maxWords' | 'maxQueries'>): string[] {
  const searchable = new RegExp(`^[a-zA-Z0-9-]+( [a-zA-Z0-9-]+){0,${settings.maxWords - 1}}$`);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of queries) {
    const query = raw.trim();
    if (!searchable.test(query) || seen.has(normalizeQuery(query))) continue;
    seen.add(normalizeQuery(query));
    result.push(query);
    if (result.length === settings.maxQueries) break;
  }
  return result;
}

/** One meaning of a word as the passes see it. */
export interface Meaning {
  definitionId: number;
  text: string;
}

/** A word with every meaning it has, and which of them need searches now. */
export interface WordMeanings {
  word: string;
  language: string;
  meanings: Meaning[];
  targetIds: number[];
}

/** The photo kind and searches of a meaning. */
export interface PlannedMeaning {
  kind: PhotoKind;
  queries: string[];
}
export type Plan = Record<number, PlannedMeaning>;

export const WriterAnswerSchema = z.strictObject({
  meanings: z.array(
    z.strictObject({
      id: z.int().describe('The id of the meaning'),
      kind: z.enum(PHOTO_KINDS),
      picture: z
        .string()
        .describe('One short English sentence: the photo that shows this meaning and none of the other meanings listed'),
      queries: z.array(z.string()).describe('English stock-photo searches, best first; empty when kind is "none"'),
    })
  ),
});
export type WriterAnswer = z.infer<typeof WriterAnswerSchema>;

const VERDICTS = ['keep', 'other_meaning', 'unrelated_results', 'too_vague', 'malformed'] as const;

export const CheckAnswerSchema = z.strictObject({
  meanings: z.array(
    z.strictObject({
      id: z.int().describe('The id of the meaning'),
      checks: z.array(
        z.strictObject({
          query: z.string(),
          verdict: z.enum(VERDICTS),
          reason: z.string().describe('What the first page of results for this search would mostly show'),
        })
      ),
      queries: z
        .array(z.string())
        .describe('The final searches, best first: the kept ones, and your own replacement when one was rejected; empty when nothing fits'),
    })
  ),
});
export type CheckAnswer = z.infer<typeof CheckAnswerSchema>;

export const ReviewAnswerSchema = z.strictObject({
  meanings: z.array(
    z.strictObject({
      id: z.int().describe('The id of the meaning'),
      photos: z.array(
        z.strictObject({
          n: z.int().describe('The number of the photo'),
          evidence: z
            .string()
            .describe('Words copied exactly from the photo description that name this meaning, comma-separated; empty when none do'),
          fits: z.boolean().describe('Whether the photo shows this meaning, so a learner would think of it'),
        })
      ),
      retryQueries: z
        .array(z.string())
        .describe('New searches when no photo fits and a better search exists; otherwise empty'),
    })
  ),
});
export type ReviewAnswer = z.infer<typeof ReviewAnswerSchema>;

/** Loads the meanings to search for with every other meaning of their words, grouped by word. */
export async function loadWordMeanings(definitionIds: number[]): Promise<WordMeanings[]> {
  const targets = await prisma.definition.findMany({
    where: { id: { in: definitionIds } },
    select: {
      id: true,
      word: {
        select: {
          id: true,
          text: true,
          dictionary: { select: { targetLanguage: true } },
          definitions: { select: { id: true, text: true }, orderBy: { id: 'asc' } },
        },
      },
    },
  });

  const byWord = new Map<number, WordMeanings>();
  for (const target of targets) {
    let entry = byWord.get(target.word.id);
    if (!entry) {
      entry = {
        word: target.word.text,
        language: target.word.dictionary.targetLanguage,
        meanings: target.word.definitions.map((d) => ({ definitionId: d.id, text: d.text })),
        targetIds: [],
      };
      byWord.set(target.word.id, entry);
    }
    entry.targetIds.push(target.id);
  }
  return [...byWord.values()];
}

/** The ids the passes have to answer for. */
export function targetIdsOf(words: WordMeanings[]): number[] {
  return words.flatMap((entry) => entry.targetIds);
}

/** The same words, asked about only the meanings `keep` accepts. */
export function narrowWords(words: WordMeanings[], keep: (id: number) => boolean): WordMeanings[] {
  return words
    .map((entry) => ({ ...entry, targetIds: entry.targetIds.filter(keep) }))
    .filter((entry) => entry.targetIds.length > 0);
}

/** The words and their meanings as the prompts list them; `detail` adds what a pass needs per meaning. */
function describeWords(words: WordMeanings[], detail: (id: number) => string): string {
  return words
    .map((entry) => {
      const lines = entry.meanings.map((meaning) => {
        const text = JSON.stringify(meaning.text);
        if (!entry.targetIds.includes(meaning.definitionId)) return `  - (context only) ${text}`;
        return `  - [id ${meaning.definitionId}] ${text}${detail(meaning.definitionId)}`;
      });
      return `Word ${JSON.stringify(entry.word)} (language: ${entry.language}), its meanings:\n${lines.join('\n')}`;
    })
    .join('\n\n');
}

function wordsRule(settings: QuerySettings): string {
  return settings.maxWords === 1 ? 'one plain English word' : `1 to ${settings.maxWords} plain English words`;
}

/** What makes a search find the right photo; shared by the writer, the check and the critic. */
function searchRules(settings: QuerySettings): string {
  return `   - Stock sites match every word of a query on its own and show popular photos first, so each query is ${wordsRule(settings)}: the main subject first, then only the words that pin down the meaning. Good: "river bank", "bank building", "baseball bat", "fruit bat", "handcuffs", "claw hammer". Bad: "person depositing money at bank counter", "bank".
   - A query names what the photo shows in English; it does not need to contain the word itself ("electrical socket" for a jack you plug into). Translate the subject: "esposas" meaning handcuffs → "handcuffs", not "wives".
   - A word with another common English meaning pulls that meaning in ("bowls jack" brings jackfruit, "bank branch" brings tree branches, "bat" brings the animal). Use such a word only when the rest of the query outweighs it, and never alone. Never give two meanings of the same word overlapping queries.
   - Use the words a photographer would tag such a photo with. No articles; only English letters, digits, spaces and hyphens.`;
}

function kindRules(settings: QuerySettings): string {
  const scene = settings.scenes
    ? `- "scene": an action, a feeling, a quality or a role of a person, shown by a typical, easy-to-read situation that stock photographers shoot: "firefighter rescue" for courage, "pickpocket" for stealing, "long jump" for leaping, "wedding couple" for a spouse. Name the people and what is happening in a few words, the way such a photo is tagged.`
    : `- "scene" is not used: give such meanings "none".`;
  return `- "object": a thing, animal, plant, place, food or material: a photo of that thing.
${scene}
- "none": no photo would make a learner think of this meaning: grammar words, forms of address, slang about a person, narrow technical or historical senses, meanings that only exist as a figure of speech. A card without a picture is better than a misleading one.`;
}

export function buildWriterPrompt(words: WordMeanings[], settings: QuerySettings): string {
  return `You choose stock-photo searches (Unsplash, Pexels, Pixabay) for language-learning flashcards. Each card shows ONE meaning of a word, and its picture must make the learner think of exactly that meaning, never of another meaning of the same word.

Below are words with all their known meanings. Answer for every meaning marked [id N]; meanings marked "(context only)" need no answer but tell you what the picture must NOT look like. "***" in a meaning stands for the word itself. Words and meanings may be in any language.

For each meaning marked [id N] return:
1. kind: what kind of photo shows it.
${kindRules(settings)}
2. picture: one short English sentence describing that photo so it could not be taken for any other listed meaning of the word. Example for "bank": "the grassy edge of a river with water beside it" for the riverside meaning, "a bank branch building with its sign" for the money meaning. Empty for "none".
3. queries: up to ${settings.maxQueries} searches that find that photo, best first; empty for "none".
${searchRules(settings)}

Answer with one entry per meaning marked [id N], using that id.

${describeWords(words, () => '')}`;
}

export function buildCheckPrompt(words: WordMeanings[], plan: Plan, settings: QuerySettings): string {
  return `You review stock-photo searches written for language-learning flashcards. Each card shows ONE meaning of a word; its picture must make the learner think of exactly that meaning and not of another meaning of the same word.

Stock sites (Unsplash, Pexels, Pixabay) match every word of a query separately and show popular photos first. A search is in English and names what the photo shows; it does not need to contain the word itself ("electrical socket" is right for a jack you plug into). For each proposed search, picture the first page of results and judge it by what the photos would show:
- keep: most results would clearly show this meaning.
- other_meaning: the photos would show another meaning of the word (listed below or commonly known), e.g. "bank" for the riverside meaning brings bank buildings.
- unrelated_results: one word of the query pulls popular photos of something else, e.g. "bowls jack" brings jackfruit, "bank branch" brings tree branches.
- too_vague: the results would be random or abstract, e.g. "attention grab", "camaraderie moment".
- malformed: not ${wordsRule(settings)}, or not English.

Then give the final searches for the meaning: the kept ones, best first, and when you rejected some and a better search exists, your own replacement following these rules:
${searchRules(settings)}
At most ${settings.maxQueries}. Return an empty list when no search would show the meaning.

Meanings marked [id N] carry the kind of photo wanted and the proposed searches; "(context only)" meanings are the other meanings of the word. "***" in a meaning stands for the word itself. Answer with one entry per meaning marked [id N], using that id.

${describeWords(words, (id) => ` → ${plan[id]?.kind ?? 'object'} photo, proposed searches: ${JSON.stringify(plan[id]?.queries ?? [])}`)}`;
}

/** A photo the search found, with the search that found it. */
export type FoundImage = GeneratedImage & { query: string };

/** The photos found for a meaning, waiting for the review. */
export interface ReviewItem {
  definitionId: number;
  kind: PhotoKind;
  /** Every search made for the meaning so far, so the critic does not repeat one. */
  queries: string[];
  candidates: FoundImage[];
}

export function buildReviewPrompt(
  words: WordMeanings[],
  items: ReviewItem[],
  settings: ReviewSettings,
  querySettings: QuerySettings
): string {
  const byId = new Map(items.map((item) => [item.definitionId, item]));
  const detail = (id: number) => {
    const item = byId.get(id);
    if (!item) return '';
    const photos = item.candidates.map((c, i) => `      ${i + 1}. ${JSON.stringify(c.description || '(no description)')}`);
    return ` → ${item.kind} photo; searches made: ${JSON.stringify(item.queries)}; photos found:\n${photos.join('\n')}`;
  };
  const critic = settings.retry
    ? `When no photo shows the meaning, act as a critic: from what the bad photos show instead, see why the searches went wrong and write up to ${querySettings.maxQueries} new searches that avoid it, following these rules:
${searchRules(querySettings)}
   Never repeat a search already made. Leave retryQueries empty when some photo fits, or when no search could do better.`
    : 'Leave retryQueries empty.';

  return `You pick photos for language-learning flashcards. Each card shows ONE meaning of a word, and its photo must make the learner think of exactly that meaning, never of another meaning of the same word.

For each meaning marked [id N] below you get the photos an image bank found, numbered, each with what the bank says it shows (its tags or caption). Tags list what is in the photo, most important first, and often repeat the search words even when the photo does not show them, so judge by the whole description, not by one matching word.

You cannot see the photos, only their descriptions, so never assume anything the description does not say. For every photo, first copy into "evidence" the words of its description that name this meaning (exactly as written there), or leave it empty when no word does; then say whether it fits. A photo with empty evidence never fits. A word that itself has several meanings ("spring", "bank", "jack") is evidence only together with a word that pins down this meaning ("spring water", "river bank").
- For an object photo, evidence is the name of the object itself or an unmistakable name for it, not of things around it: for a car jack "jack" is evidence, "car" or "tire-change" is not; for a ship's flag "flag" or "ensign" is, "tall-ship, mast" is not; for a socket "socket" or "outlet" is, "electricity" is not.
- For a scene photo, evidence is the words naming the situation that shows the meaning, the way the searches describe it: "wedding, couple" for a spouse, "friendship, friends" for a friend, "stock-market, chart" for a rise in prices, "pickpocket, theft" for stealing. People who are merely present are not: "man, portrait" does not show a friend, "silhouette, friends, walking" does not show betrayal.
Drop photos that show another meaning of the word, something that only shares a word with the meaning (tree branches for a bank branch, jackfruit for a bowls jack), or only a part, a symbol or a drawing of it. Better no photo than a misleading one.

${critic}

"(context only)" meanings are the other meanings of the word. "***" in a meaning stands for the word itself. Answer with one entry per meaning marked [id N], using that id.

${describeWords(words, detail)}`;
}

/** The writer's kind and searches per meaning; a meaning the model left out gets none. */
export function readWriterAnswer(words: WordMeanings[], answer: WriterAnswer, settings: QuerySettings): Plan {
  const plan: Plan = {};
  const answered = new Map(answer.meanings.map((m) => [m.id, m]));
  for (const id of targetIdsOf(words)) {
    const entry = answered.get(id);
    if (!entry) {
      console.error(`Image query writer left out definition ${id}`);
    }
    const kind = entry && (entry.kind !== 'scene' || settings.scenes) ? entry.kind : 'none';
    plan[id] = { kind, queries: entry && kind !== 'none' ? keepSearchableQueries(entry.queries, settings) : [] };
  }
  return plan;
}

/** Only meanings the writer found searches for go to the check. */
export function wordsToCheck(words: WordMeanings[], plan: Plan): WordMeanings[] {
  return narrowWords(words, (id) => (plan[id]?.queries ?? []).length > 0);
}

/** The plan with the checked searches: every target of `words` gets the check's searches, empty when nothing passed. */
export function readCheckAnswer(words: WordMeanings[], plan: Plan, answer: CheckAnswer, settings: QuerySettings): Plan {
  const checked: Plan = { ...plan };
  const answered = new Map(answer.meanings.map((m) => [m.id, m]));
  for (const id of targetIdsOf(words)) {
    const entry = answered.get(id);
    if (!entry) {
      console.error(`Image query check left out definition ${id}`);
    }
    checked[id] = { kind: plan[id]?.kind ?? 'object', queries: entry ? keepSearchableQueries(entry.queries, settings) : [] };
  }
  return checked;
}

/**
 * Whether the review's evidence is really in the photo description. The review sees only the
 * description, and a weak model fills the gaps ("a car in a garage, a jack is probably there"):
 * a verdict that quotes nothing of the description is not grounded and is not kept.
 */
export function isQuoted(evidence: string, description: string): boolean {
  const pieces = evidence
    .split(',')
    .map((piece) => piece.trim().toLowerCase())
    .filter((piece) => piece.length > 0);
  const text = description.toLowerCase();
  return pieces.length > 0 && pieces.every((piece) => text.includes(piece));
}

export interface ReviewedMeaning {
  keep: FoundImage[];
  /** New searches the critic wrote, none of them made before; empty when it wrote none. */
  retryQueries: string[];
}

/** The kept photos and the critic's searches per reviewed meaning; a meaning left out keeps nothing. */
export function readReviewAnswer(
  items: ReviewItem[],
  answer: ReviewAnswer,
  settings: ReviewSettings,
  querySettings: QuerySettings
): Record<number, ReviewedMeaning> {
  const answered = new Map(answer.meanings.map((m) => [m.id, m]));
  const result: Record<number, ReviewedMeaning> = {};
  for (const item of items) {
    const entry = answered.get(item.definitionId);
    if (!entry) {
      console.error(`Image review left out definition ${item.definitionId}`);
      result[item.definitionId] = { keep: [], retryQueries: [] };
      continue;
    }
    const seen = new Set<string>();
    const keep: FoundImage[] = [];
    // The bank's own order, which is its relevance order
    const fitting = entry.photos
      .filter((p) => p.fits && isQuoted(p.evidence, item.candidates[p.n - 1]?.description ?? ''))
      .map((p) => p.n)
      .sort((a, b) => a - b);
    for (const n of fitting) {
      const photo = item.candidates[n - 1];
      if (!photo || seen.has(photo.pageUrl)) continue;
      seen.add(photo.pageUrl);
      keep.push(photo);
      if (keep.length === settings.maxImages) break;
    }
    const made = new Set(item.queries.map(normalizeQuery));
    const retryQueries =
      settings.retry && keep.length === 0
        ? keepSearchableQueries(entry.retryQueries, querySettings).filter((q) => !made.has(normalizeQuery(q)))
        : [];
    result[item.definitionId] = { keep, retryQueries };
  }
  return result;
}

export function writerRequest(words: WordMeanings[], settings: QuerySettings): LlmRequest {
  return { prompt: buildWriterPrompt(words, settings), jsonSchema: toStrictJsonSchema(WriterAnswerSchema) };
}

export function checkRequest(words: WordMeanings[], plan: Plan, settings: QuerySettings): LlmRequest {
  return { prompt: buildCheckPrompt(words, plan, settings), jsonSchema: toStrictJsonSchema(CheckAnswerSchema) };
}

/** The review of `items`, asked about only the meanings they are for. */
export function reviewRequest(
  words: WordMeanings[],
  items: ReviewItem[],
  settings: ReviewSettings,
  querySettings: QuerySettings
): LlmRequest {
  const reviewWords = narrowWords(words, (id) => items.some((item) => item.definitionId === id));
  return {
    prompt: buildReviewPrompt(reviewWords, items, settings, querySettings),
    jsonSchema: toStrictJsonSchema(ReviewAnswerSchema),
  };
}

/** The model a pass runs on, and how it is asked (Flex applies to Gemini only). */
export interface PassModel {
  provider: typeof env.LLM_PROVIDER;
  model: string;
  mode: LlmMode;
}

/** One pass: a direct call at the pass's tier, or a request of a provider batch job in batch mode. */
function askPass<T extends z.ZodType>(schema: T, prompt: string, llm: PassModel): Promise<z.output<T>> {
  const target = { provider: llm.provider, model: llm.model };
  if (llm.mode === 'batch') return generateStructuredInBatch(schema, prompt, target);
  return generateStructured(schema, prompt, {
    ...target,
    serviceTier: llm.mode === 'flex' && llm.provider === 'gemini' ? 'flex' : 'standard',
  });
}

export interface PlannedQueries {
  /** Final kind and searches per meaning; no searches when no photo can show it. */
  plan: Plan;
  writer: WriterAnswer;
  check: CheckAnswer | null;
}

/** The writer and the check: one LLM call per pass for the whole batch. */
export async function planImageQueries(
  words: WordMeanings[],
  settings: QuerySettings,
  options: { check: boolean; llm: PassModel }
): Promise<PlannedQueries> {
  const writer = await askPass(WriterAnswerSchema, buildWriterPrompt(words, settings), options.llm);
  const plan = readWriterAnswer(words, writer, settings);

  const toCheck = wordsToCheck(words, plan);
  if (!options.check || toCheck.length === 0) {
    return { plan, writer, check: null };
  }

  const check = await askPass(CheckAnswerSchema, buildCheckPrompt(toCheck, plan, settings), options.llm);
  return { plan: readCheckAnswer(toCheck, plan, check, settings), writer, check };
}

/** The review as one LLM call for the whole batch. */
export async function reviewFoundImages(
  words: WordMeanings[],
  items: ReviewItem[],
  settings: ReviewSettings,
  querySettings: QuerySettings,
  llm: PassModel
): Promise<{ reviewed: Record<number, ReviewedMeaning>; answer: ReviewAnswer }> {
  const { prompt } = reviewRequest(words, items, settings, querySettings);
  const answer = await askPass(ReviewAnswerSchema, prompt, llm);
  return { reviewed: readReviewAnswer(items, answer, settings, querySettings), answer };
}
