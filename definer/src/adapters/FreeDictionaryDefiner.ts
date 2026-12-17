import { z } from 'zod';
import type { DefinitionItem, IDefiner, LlmOverride } from '../core/IDefiner';
import { generateStructured } from '../core/llm_client';
import type { LanguageCode } from '../types/language';
import { CEFR_LEVELS } from './LLMAdapter';

/** Response of the Translator service's POST /api/v1/translate. */
const TranslatorResponseSchema = z.strictObject({
  translations: z.array(z.string()),
});

const definitionLevelsAnswerSchema = z.strictObject({
  words: z.array(
    z.strictObject({
      wordIndex: z.int().describe('1-based index corresponding to the word'),
      definitionsByIndex: z.array(
        z.strictObject({
          definitionIndex: z.int().describe('1-based index corresponding to the definition of this word'),
          tags: z.array(z.string()).describe('Tags for this definition'),
          levels: z.array(z.enum(CEFR_LEVELS)).describe('Applicable CEFR proficiency levels, e.g. ["A1", "A2"] or ["B1"]'),
        })
      ),
    })
  ),
});

export interface FreeDictionaryDefinerOptions {
  translatorApiUrl: string;
  translatorAppType: 'googletranslate' | 'mock' | 'laratranslate' | 'llm' | 'mistral' | 'gemini';
  llmServiceUrl: string;
  llmProvider: 'mistral' | 'gemini' | 'mock';
  llmModel: string;
  /** Passed to the Translator when English definitions are translated; null = Translator's env LLM. */
  translatorLlm: LlmOverride | null;
}

// interface RawDefinition {
//   text: string;
//   partOfSpeech: string | null;
//   tags: string[];
// }

export type FreeDictionaryResponse = {
  word: string;
  entries: FreeDictionaryEntry[];
}

export type FreeDictionaryEntry = {
  partOfSpeech: string;
  senses: FreeDictionarySense[];
}

export type FreeDictionarySense = {
  definition: string;
  subsenses: FreeDictionarySense[];
  tags: string[];
}

export class FreeDictionaryDefiner implements IDefiner {
  private translatorApiUrl: string;
  private translatorAppType: 'googletranslate' | 'mock' | 'laratranslate' | 'llm' | 'mistral' | 'gemini';
  private llmServiceUrl: string;
  private llmProvider: 'mistral' | 'gemini' | 'mock';
  private llmModel: string;
  private translatorLlm: LlmOverride | null;

  constructor(options: FreeDictionaryDefinerOptions) {
    this.translatorApiUrl = options.translatorApiUrl;
    this.translatorAppType = options.translatorAppType;
    this.llmServiceUrl = options.llmServiceUrl;
    this.llmProvider = options.llmProvider;
    this.llmModel = options.llmModel;
    this.translatorLlm = options.translatorLlm;
  }

  async define(text: string, language: LanguageCode): Promise<DefinitionItem[]> {
    const [result] = await this.defineBatch([text], language);
    return result || [];
  }

  async defineBatch(texts: string[], language: LanguageCode): Promise<DefinitionItem[][]> {
    if (texts.length === 0) return [];

    try {
      // 1. Fetch raw FreeDictionary definitions in parallel for all texts
      const rawDefinitionsByWord = await Promise.all(
        texts.map(async (text) => {
          const entry = encodeURIComponent(text.trim().toLowerCase());
          const url = `https://freedictionaryapi.com/api/v1/entries/${language}/${entry}`;

          try {
            const response = await fetch(url);
            if (!response.ok) {
              if (response.status === 404) {
                return [];
              }
              throw new Error(`Failed to fetch from FreeDictionary API: ${response.status} ${response.statusText}`);
            }

            const data: FreeDictionaryResponse = await response.json();
            const defs: DefinitionItem[] = data.entries.flatMap(({ partOfSpeech, senses }) =>
              senses.map(({ definition: defText, tags }) => ({
                text: defText,
                partOfSpeech,
                tags,
                levels: [],
              }))
            );
            return defs;
          } catch (error) {
            console.error(`FreeDictionary API error for "${text}":`, error);
            return [];
          }
        })
      );

      // Collect all definitions that need translation (if non-English) and level tagging
      interface FlatDefRef {
        wordIdx: number;
        defIdx: number;
        text: string;
      }
      const flatDefs: FlatDefRef[] = [];
      rawDefinitionsByWord.forEach((defs, wordIdx) => {
        defs.forEach((d, defIdx) => {
          flatDefs.push({ wordIdx, defIdx, text: d.text });
        });
      });

      if (flatDefs.length === 0) {
        return texts.map(() => []);
      }

      // 2. FreeDictionary definitions are in English.
      // If language is not English, translate them in a single batch via Translator
      const normalizedLang = language.trim().toLowerCase();
      if (normalizedLang !== 'en' && !normalizedLang.startsWith('en-')) {
        const transResponse = await fetch(this.translatorApiUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            sourceLanguage: 'en',
            targetLanguage: language,
            texts: flatDefs.map((d) => d.text),
            translatorApp: this.translatorAppType,
            llm: this.translatorLlm,
          }),
        });

        if (!transResponse.ok) {
          const errorText = await transResponse.text();
          throw new Error(`Failed to translate definitions via Translator service: ${transResponse.status} ${errorText}`);
        }

        const { translations } = TranslatorResponseSchema.parse(await transResponse.json());
        if (translations.length !== flatDefs.length) {
          throw new Error(`Translator returned ${translations.length} translation(s) for ${flatDefs.length} definition(s)`);
        }
        translations.forEach((translatedText, i) => {
          const ref = flatDefs[i];
          rawDefinitionsByWord[ref.wordIdx][ref.defIdx].text = translatedText;
        });
      }

      // 3. Batch LLM call to determine CEFR levels and tags across all words
      const wordsPromptBlocks = texts
        .map((text, wordIdx) => {
          const defs = rawDefinitionsByWord[wordIdx];
          if (!defs || defs.length === 0) return null;
          const defLines = defs
            .map((d, dIdx) => `  ${dIdx + 1}. [${d.partOfSpeech || 'unknown'}] ${d.text}`)
            .join('\n');
          return `Word [${wordIdx + 1}] "${text}":\n${defLines}`;
        })
        .filter(Boolean)
        .join('\n\n');

      const prompt = `Given the words/phrases in language "${language}" and their respective definitions below, determine the applicable CEFR proficiency level(s) (A1, A2, B1, B2, C1, C2) and relevant tags for each definition.
A single definition can belong to one or more CEFR levels.

${wordsPromptBlocks}

For each word by 1-based index (wordIndex), provide definitionsByIndex array with 1-based index (definitionIndex), tags, and CEFR levels.`;

      const { words } = await generateStructured(this.llmServiceUrl, definitionLevelsAnswerSchema, prompt, {
        provider: this.llmProvider,
        model: this.llmModel,
      });

      // Levels & tags by `${wordIdx}:${defIdx}`; indexes outside the asked ones match nothing
      const levelsMap = new Map<string, { levels: string[]; tags: string[] }>();
      for (const word of words) {
        for (const definition of word.definitionsByIndex) {
          levelsMap.set(`${word.wordIndex - 1}:${definition.definitionIndex - 1}`, {
            levels: definition.levels,
            tags: definition.tags,
          });
        }
      }

      return rawDefinitionsByWord.map((defs, wIdx) =>
        defs.map((d, dIdx): DefinitionItem => {
          const meta = levelsMap.get(`${wIdx}:${dIdx}`);
          return {
            text: d.text,
            partOfSpeech: d.partOfSpeech,
            tags: Array.from(new Set([...d.tags, ...(meta ? meta.tags : [])])),
            levels: meta ? meta.levels : [],
          };
        })
      );
    } catch (error) {
      console.error('FreeDictionary API error:', error);
      return texts.map(() => []);
    }
  }
}


