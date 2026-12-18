import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../../prisma';
import type { GeneratedImage } from './image.type';
import {
  buildCheckPrompt,
  buildReviewPrompt,
  buildWriterPrompt,
  type FoundImage,
  isQuoted,
  keepSearchableQueries,
  loadWordMeanings,
  normalizeQuery,
  type PassModel,
  planImageQueries,
  QUERY_SETTINGS,
  REVIEW_SETTINGS,
  type ReviewItem,
  readCheckAnswer,
  readReviewAnswer,
  readWriterAnswer,
  reviewFoundImages,
  type WordMeanings,
  wordsToCheck,
} from './image_query.service';

// LLM generate calls go through undici's fetch (for long timeouts); route them into the global fetch mock
vi.mock('undici', async (importOriginal) => ({
  ...(await importOriginal<typeof import('undici')>()),
  fetch: (url: string, init: RequestInit) => global.fetch(url, init),
}));

/** "bank" with three meanings, of which the money and river ones need searches. */
const BANK: WordMeanings = {
  word: 'bank',
  language: 'en',
  meanings: [
    { definitionId: 1, text: 'an organization where people keep money' },
    { definitionId: 2, text: 'the land alongside a river' },
    { definitionId: 3, text: 'a row of similar things' },
  ],
  targetIds: [1, 2],
};

const LLM: PassModel = { provider: 'mock', model: 'mock', mode: 'standard' };
const PLAN_OPTIONS = { check: true, llm: LLM };

function photo(description: string, query = 'river bank'): FoundImage {
  return {
    url: `https://cdn.example/${encodeURIComponent(description)}.jpg`,
    hotlink: false,
    authorName: 'author',
    authorUrl: null,
    pageUrl: `https://pixabay.com/photos/${encodeURIComponent(description)}/`,
    providerName: 'Pixabay',
    providerUrl: 'https://pixabay.com/',
    license: null,
    description,
    useUrl: null,
    query,
  } satisfies GeneratedImage & { query: string };
}

function llmAnswer(data: unknown): Response {
  return { ok: true, json: async () => ({ data }) } as unknown as Response;
}

describe('image query planning', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  describe('normalizeQuery', () => {
    it('keys a query by its lowercase text', () => {
      expect(normalizeQuery(' River Bank ')).toBe('river bank');
    });
  });

  describe('keepSearchableQueries', () => {
    it('passes the model queries as written, dropping ones the image-generator rejects, long ones, repeats, and more than 2', () => {
      expect(
        keepSearchableQueries(
          ['River bank', 'café table', '', 'claw hammer on old wood', 'cricket bat pitch stumps', 'river bank', 'muddy riverbank', 'grassy shore'],
          { maxWords: 3, maxQueries: 2 }
        )
      ).toEqual(['River bank', 'muddy riverbank']);
    });

    it('allows as many words per search as the settings say', () => {
      expect(keepSearchableQueries(['cricket bat pitch stumps', 'claw hammer on old wood'], { maxWords: 4, maxQueries: 2 })).toEqual([
        'cricket bat pitch stumps',
      ]);
    });
  });

  describe('prompts', () => {
    it('shows the writer every meaning of the word and asks only for the marked ones', () => {
      const prompt = buildWriterPrompt([BANK], QUERY_SETTINGS);

      expect(prompt).toContain('Word "bank" (language: en), its meanings:');
      expect(prompt).toContain('[id 1] "an organization where people keep money"');
      expect(prompt).toContain('[id 2] "the land alongside a river"');
      expect(prompt).toContain('(context only) "a row of similar things"');
      expect(prompt).toContain('never give two meanings of the same word overlapping queries'.replace('never', 'Never'));
      expect(prompt).toContain('"***" in a meaning stands for the word itself');
      expect(prompt).toContain('"scene": an action, a feeling');
    });

    it('tells the writer to give actions no photo when scenes are off', () => {
      expect(buildWriterPrompt([BANK], { ...QUERY_SETTINGS, scenes: false })).toContain('"scene" is not used');
    });

    it('shows the check the proposed searches next to each meaning', () => {
      const prompt = buildCheckPrompt(
        [BANK],
        { 1: { kind: 'scene', queries: ['bank teller'] }, 2: { kind: 'object', queries: ['river bank'] } },
        QUERY_SETTINGS
      );

      expect(prompt).toContain('[id 1] "an organization where people keep money" → scene photo, proposed searches: ["bank teller"]');
      expect(prompt).toContain('[id 2] "the land alongside a river" → object photo, proposed searches: ["river bank"]');
      expect(prompt).toContain('(context only) "a row of similar things"');
      expect(prompt).toContain('other_meaning');
    });

    it('shows the review each found photo by its description, with the searches made', () => {
      const items: ReviewItem[] = [
        { definitionId: 2, kind: 'object', queries: ['river bank'], candidates: [photo('river, water, grass'), photo('')] },
      ];
      const prompt = buildReviewPrompt([{ ...BANK, targetIds: [2] }], items, REVIEW_SETTINGS, QUERY_SETTINGS);

      expect(prompt).toContain('[id 2] "the land alongside a river" → object photo; searches made: ["river bank"]; photos found:');
      expect(prompt).toContain('1. "river, water, grass"');
      expect(prompt).toContain('2. "(no description)"');
      expect(prompt).toContain('act as a critic');
    });

    it('tells the review to write no new searches when retries are off', () => {
      const items: ReviewItem[] = [{ definitionId: 2, kind: 'object', queries: ['river bank'], candidates: [] }];
      const prompt = buildReviewPrompt([BANK], items, { ...REVIEW_SETTINGS, retry: false }, QUERY_SETTINGS);

      expect(prompt).toContain('Leave retryQueries empty.');
      expect(prompt).not.toContain('act as a critic');
    });
  });

  describe('reading answers', () => {
    it('keeps searchable writer queries per meaning and gives a left-out meaning none', () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const plan = readWriterAnswer(
        [BANK],
        {
          meanings: [
            { id: 1, kind: 'object', picture: 'a bank branch', queries: ['bank building', 'bank teller at counter with money'] },
          ],
        },
        QUERY_SETTINGS
      );

      expect(plan).toEqual({ 1: { kind: 'object', queries: ['bank building'] }, 2: { kind: 'none', queries: [] } });
    });

    it('drops the searches of a scene when scenes are off, and of a meaning no photo shows', () => {
      const plan = readWriterAnswer(
        [BANK],
        {
          meanings: [
            { id: 1, kind: 'scene', picture: 'a teller', queries: ['bank teller'] },
            { id: 2, kind: 'none', picture: '', queries: ['river bank'] },
          ],
        },
        { ...QUERY_SETTINGS, scenes: false }
      );

      expect(plan).toEqual({ 1: { kind: 'none', queries: [] }, 2: { kind: 'none', queries: [] } });
    });

    it('sends to the check only meanings with proposed searches', () => {
      const none = { kind: 'none' as const, queries: [] };
      expect(wordsToCheck([BANK], { 1: { kind: 'object', queries: ['bank building'] }, 2: none })).toEqual([
        { ...BANK, targetIds: [1] },
      ]);
      expect(wordsToCheck([BANK], { 1: none, 2: none })).toEqual([]);
    });

    it('takes the final searches from the check, ignoring answers for meanings it was not asked about', () => {
      const plan = { 1: { kind: 'object' as const, queries: ['bank'] }, 2: { kind: 'none' as const, queries: [] } };
      const checked = readCheckAnswer([{ ...BANK, targetIds: [1] }], plan, {
        meanings: [
          {
            id: 1,
            checks: [{ query: 'bank', verdict: 'other_meaning', reason: 'river banks too' }],
            queries: ['bank building'],
          },
          { id: 3, checks: [], queries: ['switch panel'] },
        ],
      }, QUERY_SETTINGS);

      expect(checked).toEqual({ 1: { kind: 'object', queries: ['bank building'] }, 2: { kind: 'none', queries: [] } });
    });

    it('counts evidence only when every piece of it is in the photo description', () => {
      expect(isQuoted('jack, hydraulic', 'hydraulic, isolated, jack, tool')).toBe(true);
      expect(isQuoted('Jack', 'hydraulic, jack')).toBe(true);
      expect(isQuoted('jack, lifting', 'car, tire, jack')).toBe(false);
      expect(isQuoted(' , ', 'car, jack')).toBe(false);
      expect(isQuoted('', 'car, jack')).toBe(false);
    });

    const river: ReviewItem = {
      definitionId: 2,
      kind: 'object',
      queries: ['river bank'],
      candidates: [photo('tree, branch'), photo('riverbank, water'), photo('river, shore, grass'), photo('river, bank, fog'), photo('riverbank, boat')],
    };

    it('keeps fitting photos whose evidence is quoted, in the bank order, up to the limit', () => {
      const reviewed = readReviewAnswer(
        [river],
        {
          meanings: [
            {
              id: 2,
              photos: [
                { n: 5, evidence: 'riverbank', fits: true },
                { n: 1, evidence: 'branch', fits: false },
                { n: 2, evidence: 'riverbank', fits: true },
                { n: 3, evidence: 'river shore', fits: true },
                { n: 4, evidence: 'river, bank', fits: true },
              ],
              retryQueries: ['riverbank grass'],
            },
          ],
        },
        { maxImages: 2, retry: true },
        QUERY_SETTINGS
      );

      // Photo 3's evidence is not in its description ("river, shore" is), so it is not kept
      expect(reviewed[2].keep.map((p) => p.description)).toEqual(['riverbank, water', 'river, bank, fog']);
      expect(reviewed[2].retryQueries).toEqual([]);
    });

    it("takes the critic's new searches only when nothing fit, without searches already made", () => {
      const answer = {
        meanings: [
          {
            id: 2,
            photos: [{ n: 1, evidence: '', fits: true }],
            retryQueries: ['River bank', 'riverbank grass', 'muddy river shore with reeds and boats'],
          },
        ],
      };

      expect(readReviewAnswer([river], answer, REVIEW_SETTINGS, QUERY_SETTINGS)[2]).toEqual({
        keep: [],
        retryQueries: ['riverbank grass'],
      });
      expect(readReviewAnswer([river], answer, { ...REVIEW_SETTINGS, retry: false }, QUERY_SETTINGS)[2].retryQueries).toEqual([]);
    });

    it('keeps nothing for a meaning the review left out', () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      expect(readReviewAnswer([river], { meanings: [] }, REVIEW_SETTINGS, QUERY_SETTINGS)).toEqual({
        2: { keep: [], retryQueries: [] },
      });
    });
  });

  describe('loadWordMeanings', () => {
    it('groups the definitions by word with all meanings of the word as context', async () => {
      const word = {
        id: 7,
        text: 'bank',
        dictionary: { targetLanguage: 'en' },
        definitions: [
          { id: 1, text: 'money' },
          { id: 2, text: 'river' },
          { id: 3, text: 'row' },
        ],
      };
      vi.spyOn(prisma.definition, 'findMany').mockResolvedValue([
        { id: 1, word },
        { id: 2, word },
      ] as never);

      const words = await loadWordMeanings([1, 2, 99]);

      expect(words).toEqual([
        {
          word: 'bank',
          language: 'en',
          meanings: [
            { definitionId: 1, text: 'money' },
            { definitionId: 2, text: 'river' },
            { definitionId: 3, text: 'row' },
          ],
          targetIds: [1, 2],
        },
      ]);
    });
  });

  describe('planImageQueries', () => {
    it('writes searches for the whole batch in one call and checks them in a second one', async () => {
      const prompts: string[] = [];
      global.fetch = vi
        .fn()
        .mockImplementationOnce(async (_url: unknown, init?: RequestInit) => {
          prompts.push(JSON.parse(String(init?.body)).prompt);
          return llmAnswer({
            meanings: [
              { id: 1, kind: 'object', picture: 'a bank branch', queries: ['bank building', 'bank'] },
              { id: 2, kind: 'object', picture: 'a grassy river edge', queries: [] },
            ],
          });
        })
        .mockImplementationOnce(async (_url: unknown, init?: RequestInit) => {
          prompts.push(JSON.parse(String(init?.body)).prompt);
          return llmAnswer({
            meanings: [
              {
                id: 1,
                checks: [
                  { query: 'bank building', verdict: 'keep', reason: 'bank branches' },
                  { query: 'bank', verdict: 'other_meaning', reason: 'river banks too' },
                ],
                queries: ['bank building', 'bank vault'],
              },
            ],
          });
        });

      const { plan } = await planImageQueries([BANK], QUERY_SETTINGS, PLAN_OPTIONS);

      expect(global.fetch).toHaveBeenCalledTimes(2);
      expect(plan).toEqual({ 1: { kind: 'object', queries: ['bank building', 'bank vault'] }, 2: { kind: 'object', queries: [] } });
      // The meaning without searches is not sent to the check
      expect(prompts[1]).toContain('[id 1]');
      expect(prompts[1]).not.toContain('[id 2]');
    });

    it('skips the check when the writer found nothing a photo can show', async () => {
      global.fetch = vi.fn().mockResolvedValueOnce(
        llmAnswer({
          meanings: [
            { id: 1, kind: 'none', picture: '', queries: [] },
            { id: 2, kind: 'none', picture: '', queries: [] },
          ],
        })
      );

      const planned = await planImageQueries([BANK], QUERY_SETTINGS, PLAN_OPTIONS);

      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(planned).toMatchObject({ plan: { 1: { kind: 'none', queries: [] }, 2: { kind: 'none', queries: [] } }, check: null });
    });

    it('skips the check when told to', async () => {
      global.fetch = vi.fn().mockResolvedValueOnce(
        llmAnswer({ meanings: [{ id: 1, kind: 'object', picture: 'a bank', queries: ['bank building'] }] })
      );
      vi.spyOn(console, 'error').mockImplementation(() => {});

      const planned = await planImageQueries([BANK], QUERY_SETTINGS, { ...PLAN_OPTIONS, check: false });

      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(planned.plan[1]).toEqual({ kind: 'object', queries: ['bank building'] });
    });

    it('throws when the LLM service fails, so the job is retried', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        text: async () => 'Internal Server Error',
      } as unknown as Response);

      await expect(planImageQueries([BANK], QUERY_SETTINGS, PLAN_OPTIONS)).rejects.toThrow(
        'LLM service error (500): Internal Server Error'
      );
    });
  });

  describe('reviewFoundImages', () => {
    it('reviews the whole batch in one call, asking only about the meanings with photos', async () => {
      let prompt = '';
      global.fetch = vi.fn().mockImplementationOnce(async (_url: unknown, init?: RequestInit) => {
        prompt = JSON.parse(String(init?.body)).prompt;
        return llmAnswer({ meanings: [{ id: 2, photos: [{ n: 1, evidence: 'riverbank', fits: true }], retryQueries: [] }] });
      });
      const item: ReviewItem = { definitionId: 2, kind: 'object', queries: ['river bank'], candidates: [photo('riverbank, water')] };

      const { reviewed } = await reviewFoundImages([BANK], [item], REVIEW_SETTINGS, QUERY_SETTINGS, LLM);

      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(prompt).toContain('[id 2]');
      expect(prompt).toContain('(context only) "an organization where people keep money"');
      expect(reviewed[2].keep).toEqual([item.candidates[0]]);
    });
  });
});
