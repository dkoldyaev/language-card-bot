import { Agent, fetch as undiciFetch } from 'undici';
import { z } from 'zod';
import type { DefinitionItem, IDefiner, LlmMode, LlmOverride } from '../core/IDefiner';
import type { AskLlm } from '../core/llm_client';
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
  llmProvider: 'mistral' | 'gemini' | 'mock';
  llmModel: string;
  /** Passed to the Translator when English definitions are translated; null = Translator's env LLM. */
  translatorLlm: LlmOverride | null;
  /** How the Translator asks its LLM; the same mode as `ask`. */
  llmMode: LlmMode;
  /** Sends the levels request to the LLM. */
  ask: AskLlm;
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

/**
 * In batch mode the Translator answers only when its batch job finishes, which may take hours:
 * longer than fetch waits for response headers by default.
 */
const batchTranslatorAgent = new Agent({ headersTimeout: 0, bodyTimeout: 0 });

export class FreeDictionaryDefiner implements IDefiner {
  private translatorApiUrl: string;
  private translatorAppType: 'googletranslate' | 'mock' | 'laratranslate' | 'llm' | 'mistral' | 'gemini';
  private ask: AskLlm;
  private llmProvider: 'mistral' | 'gemini' | 'mock';
  private llmModel: string;
  private translatorLlm: LlmOverride | null;
  private llmMode: LlmMode;

  constructor(options: FreeDictionaryDefinerOptions) {
    this.translatorApiUrl = options.translatorApiUrl;
    this.translatorAppType = options.translatorAppType;
    this.ask = options.ask;
    this.llmProvider = options.llmProvider;
    this.llmModel = options.llmModel;
    this.translatorLlm = options.translatorLlm;
    this.llmMode = options.llmMode;
  }

  async define(text: string, language: LanguageCode): Promise<DefinitionItem[]> {
    const [result] = await this.defineBatch([text], language);
    return result || [];
  }

  /**
   * A word FreeDictionary has no entry for gets []. Any other failure (dictionary, Translator, LLM)
   * throws: an [] would be cached and the word marked as having no definitions.
   */
  async defineBatch(texts: string[], language: LanguageCode): Promise<DefinitionItem[][]> {
    if (texts.length === 0) return [];

    // 1. Fetch raw FreeDictionary definitions in parallel for all texts
    const rawDefinitionsByWord = await Promise.all(
      texts.map(async (text) => {
        const entry = encodeURIComponent(text.trim().toLowerCase());
        const url = `https://freedictionaryapi.com/api/v1/entries/${language}/${entry}`;

        const response = await fetch(url);
        if (!response.ok) {
          // Only "no such entry" means the word has no definitions
          if (response.status === 404) {
            return [];
          }
          throw new Error(`Failed to fetch "${text}" from FreeDictionary API: ${response.status} ${response.statusText}`);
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
      const request = {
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
          llmMode: this.llmMode,
        }),
      };
      const transResponse =
        this.llmMode === 'batch'
          ? await undiciFetch(this.translatorApiUrl, { ...request, dispatcher: batchTranslatorAgent })
          : await fetch(this.translatorApiUrl, request);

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

    const { words } = await this.ask(definitionLevelsAnswerSchema, prompt, {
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
  }
}


