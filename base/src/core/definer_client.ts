import { fetch as undiciFetch } from 'undici';
import { z } from 'zod';
import type { LanguageCode } from '../types/language';
import { env } from './env';
import { type LlmMode, type LlmTarget, noTimeoutAgent } from './llm_client';

/** Typed client of the Definer service: POST `{ language, texts, definerApp, llm }` → `{ definitions }`. */

export const DEFINER_APPS = ['mistral', 'gemini', 'mock', 'freedictionary', 'llm'] as const;
export type DefinerApp = (typeof DEFINER_APPS)[number];

export const DefinitionItemSchema = z.strictObject({
  text: z.string(),
  tags: z.array(z.string()),
  partOfSpeech: z.string().nullable(),
  levels: z.array(z.string()),
});
export type DefinitionItem = z.infer<typeof DefinitionItemSchema>;

export interface DefinerCall {
  app: DefinerApp;
  /** The LLM the Definer uses for this request; null = the Definer's own env LLM. */
  llm: LlmTarget | null;
  /** How the Definer asks its LLM; in flex and batch modes the call may last minutes to hours. */
  llmMode: LlmMode;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Definitions of every text, in the order of `texts`; a text the Definer knows nothing about gets []. */
export async function defineTexts(texts: string[], language: LanguageCode, definer: DefinerCall): Promise<DefinitionItem[][]> {
  let response: Response | Awaited<ReturnType<typeof undiciFetch>>;
  try {
    const request = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ language, texts, definerApp: definer.app, llm: definer.llm, llmMode: definer.llmMode }),
    };
    response =
      definer.llmMode !== 'standard'
        ? await undiciFetch(env.DEFINER_API_URL, { ...request, dispatcher: noTimeoutAgent })
        : await fetch(env.DEFINER_API_URL, request);
  } catch (err: unknown) {
    throw new Error(
      `Failed to connect to Definer service at ${env.DEFINER_API_URL}: ${getErrorMessage(err)}. Please verify that the Definer service is running and accessible.`
    );
  }
  if (!response.ok) {
    throw new Error(`Definer API error (${response.status}): ${await response.text()}`);
  }
  const { definitions } = z
    .strictObject({ definitions: z.array(z.array(DefinitionItemSchema)) })
    .parse(await response.json());
  if (definitions.length !== texts.length) {
    throw new Error(`Definer API returned definitions for ${definitions.length} text(s), expected ${texts.length}`);
  }
  return definitions;
}
