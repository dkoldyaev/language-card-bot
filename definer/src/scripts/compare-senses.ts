import { LLMAdapter } from '../adapters/LLMAdapter';
import { directLlm } from '../core/llm_client';
import { LanguageCodeSchema } from '../types/language';

/**
 * Defines a list of words with the LLM definer and prints the definitions, to compare prompts or models.
 * Calls the LLM service directly (no job queue), so it needs only the service.
 * Usage: tsx src/scripts/compare-senses.ts <llm-service-url> <provider> <model> <lang:word> [<lang:word> ...]
 */
async function main() {
  const [serviceUrl, provider, model, ...pairs] = process.argv.slice(2);
  const adapter = new LLMAdapter({ llm: { provider: llmProvider(provider), model }, ask: directLlm(serviceUrl, 'standard') });
  const results = await Promise.all(
    pairs.map(async (pair) => {
      const [language, ...word] = pair.split(':');
      const start = Date.now();
      const definitions = await adapter.define(word.join(':'), LanguageCodeSchema.parse(language));
      return { pair, definitions, ms: Date.now() - start };
    })
  );
  for (const { pair, definitions, ms } of results) {
    console.log(`\n## ${pair}: ${definitions.length} [${ms}ms]`);
    for (const [i, d] of definitions.entries()) {
      console.log(`${String(i + 1).padStart(2)}. (${d.partOfSpeech}) [${d.levels.join(',')}] ${d.text}`);
    }
  }
}

function llmProvider(value: string): 'mistral' | 'gemini' | 'mock' {
  if (value !== 'mistral' && value !== 'gemini' && value !== 'mock') throw new Error(`Unknown provider "${value}"`);
  return value;
}

main();
