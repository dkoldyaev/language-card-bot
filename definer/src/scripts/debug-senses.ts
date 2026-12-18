import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config();

import { LLMAdapter } from '../adapters/LLMAdapter';
import { type AskLlm, directLlm } from '../core/llm_client';
import { LanguageCodeSchema } from '../types/language';

/**
 * Shows every stage of the LLM definer for one word: each request's answer and how long it took.
 * Calls the LLM service directly (no job queue), so it needs only the service.
 * Usage: tsx src/scripts/debug-senses.ts <llm-service-url> <provider> <model> <language> <word>
 */
async function main() {
  const [serviceUrl, provider, model, language, ...wordParts] = process.argv.slice(2);
  const word = wordParts.join(' ');
  const start = Date.now();
  const direct = directLlm(serviceUrl, 'standard');
  const ask: AskLlm = async (schema, prompt, llm) => {
    const sent = Date.now();
    const data = await direct(schema, prompt, llm);
    const keys = Object.keys(data as object).join(',');
    console.log(`\n--- ${keys} [sent +${sent - start}ms, took ${Date.now() - sent}ms]`);
    console.log(JSON.stringify(data, null, 1));
    return data;
  };
  if (provider !== 'mistral' && provider !== 'gemini' && provider !== 'mock') throw new Error(`Unknown provider "${provider}"`);
  const adapter = new LLMAdapter({ llm: { provider, model }, ask });
  const result = await adapter.define(word, LanguageCodeSchema.parse(language));
  console.log(`\n=== ${result.length} definition(s) in ${Date.now() - start}ms`);
  for (const [i, d] of result.entries()) console.log(`${i + 1}. (${d.partOfSpeech}) ${d.text}`);
}

main();
