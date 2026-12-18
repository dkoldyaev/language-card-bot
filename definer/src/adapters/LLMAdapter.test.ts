import { describe, expect, it, vi } from 'vitest';
import type { z } from 'zod';
import type { AskLlm } from '../core/llm_client';
import { LLMAdapter } from './LLMAdapter';
import { DraftAnswerSchema, GroupingAnswerSchema, ReviewAnswerSchema, RewriteAnswerSchema } from './sense_prompts';

type Draft = z.infer<typeof DraftAnswerSchema>;
type Grouping = z.infer<typeof GroupingAnswerSchema>;
type Review = z.infer<typeof ReviewAnswerSchema>;
type Rewrite = z.infer<typeof RewriteAnswerSchema>;

const LLM = { provider: 'mistral', model: 'mistral-small-2603' } as const;

function sense(meaning: string): Draft['senses'][number] {
  return { partOfSpeech: 'noun', meaning, example: `An example of ${meaning}.` };
}

function meaning(members: string[], text: string): Grouping['meanings'][number] {
  return { members, partOfSpeech: 'noun', text, tags: [], levels: ['A1'] };
}

function keepAll(): Review {
  return { reviews: [] };
}

/** An AskLlm answering each stage with the given answers, recording every prompt it was sent. */
function fakeLlm(answers: { drafts: Draft[]; grouping: Grouping; review: Review; rewrite?: Rewrite }) {
  const prompts: { stage: 'draft' | 'grouping' | 'review' | 'rewrite'; prompt: string }[] = [];
  let draftIndex = 0;
  const ask = vi.fn(async (schema: z.ZodType, prompt: string) => {
    if (schema === DraftAnswerSchema) {
      prompts.push({ stage: 'draft', prompt });
      return answers.drafts[draftIndex++];
    }
    if (schema === GroupingAnswerSchema) {
      prompts.push({ stage: 'grouping', prompt });
      return answers.grouping;
    }
    if (schema === ReviewAnswerSchema) {
      prompts.push({ stage: 'review', prompt });
      return answers.review;
    }
    if (schema === RewriteAnswerSchema && answers.rewrite) {
      prompts.push({ stage: 'rewrite', prompt });
      return answers.rewrite;
    }
    throw new Error('unexpected schema');
  });
  return { ask: ask as unknown as AskLlm, prompts, calls: ask };
}

describe('LLMAdapter', () => {
  it('keeps the meanings at least two drafts found and drops the ones only one draft found', async () => {
    const llm = fakeLlm({
      drafts: [
        { senses: [sense('key for a lock'), sense('tap'), sense('chess piece')] },
        { senses: [sense('key for a lock'), sense('wrench')] },
        { senses: [sense('lock key'), sense('tap'), sense('wrench')] },
      ],
      grouping: {
        meanings: [
          meaning(['A1', 'B1', 'C1'], 'Objeto para abrir una cerradura'),
          meaning(['A2', 'C2'], 'Grifo'),
          meaning(['B2', 'C3'], 'Herramienta para apretar tuercas'),
          meaning(['A3'], 'Pieza de ajedrez'),
        ],
      },
      review: keepAll(),
    });

    const result = await new LLMAdapter({ llm: LLM, ask: llm.ask }).define('llave', 'es');

    expect(result).toEqual([
      { text: 'Objeto para abrir una cerradura', partOfSpeech: 'noun', tags: [], levels: ['A1'] },
      { text: 'Grifo', partOfSpeech: 'noun', tags: [], levels: ['A1'] },
      { text: 'Herramienta para apretar tuercas', partOfSpeech: 'noun', tags: [], levels: ['A1'] },
    ]);
    expect(llm.prompts.map((p) => p.stage)).toEqual(['draft', 'draft', 'draft', 'grouping', 'review']);
    expect(llm.prompts[0].prompt).toContain('Spanish word "llave"');
    // The grouping sees every draft sense with its id; the review sees only the agreed meanings
    expect(llm.prompts[3].prompt).toContain('A3 (noun) chess piece');
    expect(llm.prompts[4].prompt).toContain('[3] (noun) Herramienta para apretar tuercas');
    expect(llm.prompts[4].prompt).not.toContain('Pieza de ajedrez');
    expect(llm.calls).toHaveBeenCalledWith(DraftAnswerSchema, expect.any(String), LLM);
  });

  it('counts an id only once and ignores ids the drafts do not have', async () => {
    const llm = fakeLlm({
      drafts: [{ senses: [sense('a')] }, { senses: [sense('a')] }, { senses: [sense('b')] }],
      grouping: {
        meanings: [
          meaning(['A1', 'B1'], 'First'),
          // B1 was already counted above and Z9 does not exist: only C1 backs this one
          meaning(['B1', 'C1', 'Z9'], 'Second'),
        ],
      },
      review: keepAll(),
    });

    const result = await new LLMAdapter({ llm: LLM, ask: llm.ask }).define('word', 'en');

    expect(result.map((d) => d.text)).toEqual(['First']);
  });

  it('drops repeats that point at an earlier kept meaning, and made-up meanings not every draft found', async () => {
    const llm = fakeLlm({
      drafts: [
        { senses: [sense('a'), sense('b'), sense('c'), sense('d'), sense('e')] },
        { senses: [sense('a'), sense('b'), sense('c'), sense('d'), sense('e')] },
        { senses: [sense('a'), sense('b'), sense('d')] },
      ],
      grouping: {
        meanings: [
          meaning(['A1', 'B1', 'C1'], 'One'),
          meaning(['A2', 'B2', 'C2'], 'Two, said again'),
          meaning(['A3', 'B3'], 'Made up'),
          meaning(['A4', 'B4', 'C3'], 'Real though doubted'),
          meaning(['A5', 'B5'], 'Repeat of a later sense'),
        ],
      },
      review: {
        reviews: [
          { index: 2, reasoning: 'same as 1', verdict: 'duplicate', duplicateOf: 1 },
          { index: 3, reasoning: 'not a meaning', verdict: 'wrong', duplicateOf: null },
          { index: 4, reasoning: 'not a meaning', verdict: 'wrong', duplicateOf: null },
          { index: 5, reasoning: 'same as a later one', verdict: 'duplicate', duplicateOf: 6 },
        ],
      },
    });

    const result = await new LLMAdapter({ llm: LLM, ask: llm.ask }).define('word', 'en');

    // Every draft found "Real though doubted", so the review cannot call it made up;
    // a repeat must point at an earlier meaning that stays
    expect(result.map((d) => d.text)).toEqual(['One', 'Real though doubted', 'Repeat of a later sense']);
  });

  it('returns no definitions without grouping or review when the drafts know no sense', async () => {
    const llm = fakeLlm({
      drafts: [{ senses: [] }, { senses: [] }, { senses: [] }],
      grouping: { meanings: [] },
      review: keepAll(),
    });

    const result = await new LLMAdapter({ llm: LLM, ask: llm.ask }).define('gatto', 'es');

    expect(result).toEqual([]);
    expect(llm.prompts.map((p) => p.stage)).toEqual(['draft', 'draft', 'draft']);
  });

  it('skips the review when no meaning was agreed on', async () => {
    const llm = fakeLlm({
      drafts: [{ senses: [sense('a')] }, { senses: [sense('b')] }, { senses: [sense('c')] }],
      grouping: { meanings: [meaning(['A1'], 'A'), meaning(['B1'], 'B'), meaning(['C1'], 'C')] },
      review: keepAll(),
    });

    const result = await new LLMAdapter({ llm: LLM, ask: llm.ask }).define('word', 'en');

    expect(result).toEqual([]);
    expect(llm.prompts.map((p) => p.stage)).not.toContain('review');
  });

  it('drops meanings with an empty definition', async () => {
    const llm = fakeLlm({
      drafts: [{ senses: [sense('a')] }, { senses: [sense('a')] }, { senses: [] }],
      grouping: { meanings: [meaning(['A1', 'B1'], '  ')] },
      review: keepAll(),
    });

    expect(await new LLMAdapter({ llm: LLM, ask: llm.ask }).define('word', 'en')).toEqual([]);
  });

  it('defines every word of a batch on its own and answers in the order of the texts', async () => {
    const ask = (async (schema: z.ZodType, prompt: string) => {
      const word = prompt.includes('"dog"') ? 'dog' : 'cat';
      if (schema === DraftAnswerSchema) return { senses: [sense(word)] };
      if (schema === GroupingAnswerSchema) return { meanings: [meaning(['A1', 'B1', 'C1'], `Meaning of the ${word.length}-letter word`)] };
      return keepAll();
    }) as unknown as AskLlm;

    const results = await new LLMAdapter({ llm: LLM, ask }).defineBatch(['dog', 'cat'], 'en');

    expect(results.map((defs) => defs.map((d) => d.text))).toEqual([['Meaning of the 3-letter word'], ['Meaning of the 3-letter word']]);
  });

  it('rewrites definitions that contain the word and drops the ones that still do', async () => {
    const llm = fakeLlm({
      drafts: [
        { senses: [sense('fruit'), sense('tree'), sense('crab apple')] },
        { senses: [sense('fruit'), sense('tree'), sense('crab apple')] },
        { senses: [] },
      ],
      grouping: {
        meanings: [
          meaning(['A1', 'B1'], 'A round fruit with firm white flesh'),
          meaning(['A2', 'B2'], 'The tree on which apples grow'),
          meaning(['A3', 'B3'], 'A small fruit similar to the common apple, such as crab apple'),
        ],
      },
      review: keepAll(),
      rewrite: {
        definitions: [
          { index: 1, containsWord: true, text: 'A fruit tree of the rose family grown in orchards' },
          { index: 2, containsWord: true, text: 'A wild sour apple' },
        ],
      },
    });

    const result = await new LLMAdapter({ llm: LLM, ask: llm.ask }).define('apple', 'en');

    expect(result.map((d) => d.text)).toEqual([
      'A round fruit with firm white flesh',
      'A fruit tree of the rose family grown in orchards',
    ]);
    // Only the definitions that may contain the word are sent
    const rewrite = llm.prompts.find((p) => p.stage === 'rewrite');
    expect(rewrite?.prompt).toContain('[1] The tree on which apples grow');
    expect(rewrite?.prompt).not.toContain('firm white flesh');
  });

  it('keeps a suspected definition the LLM finds free of the word', async () => {
    const llm = fakeLlm({
      drafts: [{ senses: [sense('scythe')] }, { senses: [sense('scythe')] }, { senses: [] }],
      grouping: { meanings: [meaning(['A1', 'B1'], 'Орудие с длинным лезвием, которым косят траву')] },
      review: keepAll(),
      rewrite: { definitions: [{ index: 1, containsWord: false, text: 'Орудие с длинным лезвием, которым косят траву' }] },
    });

    const result = await new LLMAdapter({ llm: LLM, ask: llm.ask }).define('коса', 'ru');

    expect(result.map((d) => d.text)).toEqual(['Орудие с длинным лезвием, которым косят траву']);
  });

  it('fails when an LLM request fails', async () => {
    const ask = (async () => {
      throw new Error('LLM service error (500 INTERNAL): down');
    }) as unknown as AskLlm;

    await expect(new LLMAdapter({ llm: LLM, ask }).define('word', 'en')).rejects.toThrow('LLM service error (500');
  });
});
