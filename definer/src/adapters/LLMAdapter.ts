import { z } from 'zod';
import type { DefinitionItem, IDefiner } from '../core/IDefiner';
import { generateStructured } from '../core/llm_client';
import type { LanguageCode } from '../types/language';

export const CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;

const definitionsAnswerSchema = z.strictObject({
  words: z
    .array(
      z.strictObject({
        index: z.int().describe('1-based index corresponding to the input word/phrase'),
        word: z.string().describe('The target word/phrase'),
        definitions: z
          .array(
            z.strictObject({
              text: z.string().describe('Definition text without containing the target word itself'),
              partOfSpeech: z.string().describe('Part of speech for this sense (e.g. noun, verb, adjective)'),
              tags: z.array(z.string()).describe('Usage or domain tags (e.g. formal, slang, technical)'),
              levels: z.array(z.enum(CEFR_LEVELS)).describe('Applicable CEFR proficiency levels'),
            })
          )
          .describe('Definitions for this word/phrase'),
      })
    )
    .describe('List of words with their definitions in the exact order requested'),
});

export interface LLMAdapterOptions {
  provider: 'mistral' | 'gemini' | 'mock';
  model: string;
  llmServiceUrl: string;
}

export class LLMAdapter implements IDefiner {
  private provider: 'mistral' | 'gemini' | 'mock';
  private model: string;
  private llmServiceUrl: string;

  constructor(options: LLMAdapterOptions) {
    this.provider = options.provider;
    this.model = options.model;
    this.llmServiceUrl = options.llmServiceUrl;
  }

  async define(text: string, language: LanguageCode): Promise<DefinitionItem[]> {
    const [result] = await this.defineBatch([text], language);
    return result || [];
  }

  async defineBatch(texts: string[], language: LanguageCode): Promise<DefinitionItem[][]> {
    if (texts.length === 0) {
      return [];
    }

    // Chunk into smaller batches (e.g. 5 words) to avoid LLM timeouts and payload issues
    const CHUNK_SIZE = 5;
    const allResults: DefinitionItem[][] = [];

    for (let i = 0; i < texts.length; i += CHUNK_SIZE) {
      const chunkTexts = texts.slice(i, i + CHUNK_SIZE);
      const chunkResults = await this.defineChunk(chunkTexts, language);
      allResults.push(...chunkResults);
    }

    return allResults;
  }

  private async defineChunk(texts: string[], language: LanguageCode): Promise<DefinitionItem[][]> {
    const itemsFormat = texts.map((t, idx) => `[${idx + 1}] "${t}"`).join('\n');
    const prompt = `Please provide a comprehensive and extensive list with the maximum possible number of distinct definitions and senses for each of the following words/phrases in the language "${language}".
Cover all proficiency levels from beginner (A1, A2) to intermediate (B1, B2) and advanced/mastery (C1, C2), ranging from simple, accessible explanations to nuanced, figurative, formal, and specialized meanings.

CRITICAL REQUIREMENTS:
1. For each word/phrase, return its definitions under its corresponding 1-based index or word text.
2. Under NO circumstances should the target word or phrase (including its inflections, plurals, or variations, case-insensitive) appear anywhere in the text of its definitions. Never provide circular definitions or the word itself; explain the meaning purely through description, context, and function.
3. For each definition sense, you must provide:
   - "text": The explanation of the meaning purely through description, context, and function.
   - "partOfSpeech": The part of speech for this sense (e.g. noun, verb, adjective, adverb, preposition, conjunction, idiom, etc.).
   - "tags": An array of relevant usage, domain, or stylistic tags (e.g. "formal", "informal", "slang", "technical", "archaic", "literary", "idiomatic", etc.). If no special tags apply, return an empty array.
   - "levels": An array of applicable CEFR proficiency levels (A1, A2, B1, B2, C1, C2) where this definition sense is typically learned or used. A definition may span multiple levels (e.g. ["A1", "A2"] or ["B1"]).

Words/phrases:
${itemsFormat}`;

    const { words } = await generateStructured(this.llmServiceUrl, definitionsAnswerSchema, prompt, {
      provider: this.provider,
      model: this.model,
    });

    const results: DefinitionItem[][] = texts.map(() => []);
    for (const entry of words) {
      if (entry.index < 1 || entry.index > texts.length) {
        throw new Error(`LLM answered for word index ${entry.index}, but only ${texts.length} word(s) were asked`);
      }
      // Strict decoding cannot forbid an empty string (providers ignore minLength), so empty definitions are dropped
      results[entry.index - 1] = entry.definitions.filter((definition) => definition.text !== '');
    }
    return results;
  }
}

