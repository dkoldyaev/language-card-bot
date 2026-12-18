import path from 'node:path';
import dotenv from 'dotenv';

// Load service-level .env first, then root .env if running from workspace
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config();

import { z } from 'zod';
import { LLMAdapter } from '../adapters/LLMAdapter';
import { configured, env } from '../core/env';
import type { ITranslator, LlmMode, TranslatorAppType } from '../core/ITranslator';
import { batchLlm } from '../core/llm_batch';
import { directLlm } from '../core/llm_client';
import { askLlm, TranslatorFactory } from '../core/TranslatorFactory';
import { type LanguageCode, LanguageCodeSchema } from '../types/language';

function printUsage() {
  console.log(`
Usage:
  npm run test:cli -- [options] [texts...]
  npm run translator:cli -- [options] [texts...]

Arguments:
  [texts...]                            Texts to translate (or use --text/-t)

Options:
  --text, -t <text>                     Text(s) to translate (can specify multiple times or comma-separated)
  --from, --source-lang, -s <lang>      Source language code (e.g. en, es, ru)
  --to, --target-lang, -l, -d <lang>    Target language code (e.g. ru, es, fr, en)
  --app, --source, -a <type>            Translator app/source: 'googletranslate' | 'mock' | 'laratranslate' | 'llm' | 'mistral' | 'gemini'
  --model, -m <model>                   Override LLM model name (when using llm/mistral/gemini)
  --provider, -p <provider>             Override LLM provider ('mistral' | 'gemini' | 'mock')
  --llm-url <url>                       Override LLM service URL (its generate endpoint, or its batches
                                        endpoint with --batch)
  --batch                               Ask the LLM through a provider batch job (half price, may take up to
                                        ~24 h) and wait for it; needs LLM_BATCHES_URL and
                                        LLM_BATCH_POLL_INTERVAL_MS in this service's env (or of the running
                                        service with --http). Only for the LLM apps: llm, mistral, gemini
  --no-flex                             Ask Gemini at the standard tier. By default the CLI uses Gemini Flex
                                        inference: half price, but a request may take minutes. Mistral has
                                        no Flex and always runs at the standard tier
  --url, --http [endpoint]              Send HTTP POST to running Translator service instead of direct execution
  --json, --raw                         Output result as raw JSON
  --help, -h                            Show this help message

Examples:
  # Direct test using Lara Translate
  npm run translator:cli -- --from en --to ru --app laratranslate --text "Hello world"

  # Direct test translating multiple texts using Mistral LLM
  npm run translator:cli -- --from en --to es --app mistral -t "Good morning" -t "How are you?"

  # The same through a provider batch job
  npm run translator:cli -- --from en --to es --app mistral -t "Good morning" -t "How are you?" --batch

  # Test running HTTP service
  npm run translator:cli -- --from en --to ru --app mock --text "test" --http
`);
}

interface ParsedArgs {
  texts: string[];
  sourceLanguage: LanguageCode;
  targetLanguage: LanguageCode;
  app: TranslatorAppType;
  model?: string;
  provider?: 'mistral' | 'gemini' | 'mock';
  llmUrl?: string;
  httpUrl?: string;
  batch: boolean;
  flex: boolean;
  isJson: boolean;
}

function parseArgs(): ParsedArgs {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    printUsage();
    process.exit(0);
  }

  const rawTexts: string[] = [];
  const positional: string[] = [];
  let sourceLanguage: string | undefined;
  let targetLanguage: string | undefined;
  let app: string | undefined;
  let model: string | undefined;
  let provider: string | undefined;
  let llmUrl: string | undefined;
  let httpUrl: string | undefined;
  let isJson = false;
  let batch = false;
  let flex = true;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];

    if (arg === '--text' || arg === '-t') {
      const val = argv[++i];
      if (val) {
        const trimmed = val.trim();
        if (trimmed) rawTexts.push(trimmed);
      }
    } else if (arg === '--from' || arg === '--source-lang' || arg === '-s') {
      sourceLanguage = argv[++i];
    } else if (arg === '--to' || arg === '--target-lang' || arg === '-l' || arg === '-d') {
      targetLanguage = argv[++i];
    } else if (arg === '--app' || arg === '--source' || arg === '-a') {
      app = argv[++i];
    } else if (arg === '--model' || arg === '-m') {
      model = argv[++i];
    } else if (arg === '--provider' || arg === '-p') {
      provider = argv[++i];
    } else if (arg === '--llm-url') {
      llmUrl = argv[++i];
    } else if (arg === '--url') {
      httpUrl = argv[++i];
    } else if (arg === '--http') {
      const next = argv[i + 1];
      if (next && !next.startsWith('-')) {
        httpUrl = argv[++i];
      } else {
        httpUrl = `http://localhost:${env.PORT}/api/v1/translate`;
      }
    } else if (arg === '--batch') {
      batch = true;
    } else if (arg === '--no-flex') {
      flex = false;
    } else if (arg === '--json' || arg === '--raw') {
      isJson = true;
    } else if (!arg.startsWith('-')) {
      positional.push(arg);
    } else {
      console.error(`Unknown option: ${arg}`);
      printUsage();
      process.exit(1);
    }
  }

  if (rawTexts.length === 0 && positional.length > 0) {
    rawTexts.push(positional.join(' '));
  }

  const resolvedApp = app !== undefined ? app : (provider !== undefined ? provider : env.APP_TYPE);
  const resolvedSourceLang = sourceLanguage;
  const resolvedTargetLang = targetLanguage;

  const validApps = ['googletranslate', 'mock', 'laratranslate', 'llm', 'mistral', 'gemini'] as const;
  const validProviders = ['mistral', 'gemini', 'mock'] as const;

  const schema = z.object({
    texts: z.array(z.string().min(1)).min(1, 'At least one text to translate is required (pass via --text/-t or arguments)'),
    sourceLanguage: LanguageCodeSchema,
    targetLanguage: LanguageCodeSchema,
    app: z.enum(validApps, {
      message: `Invalid app type "${resolvedApp}". Must be one of: ${validApps.join(', ')}`,
    }),
    provider: z.enum(validProviders).optional(),
    model: z.string().optional(),
    llmUrl: z.string().optional(),
    httpUrl: z.string().optional(),
    batch: z.boolean(),
    flex: z.boolean(),
    isJson: z.boolean(),
  }).refine((args) => !args.batch || ['llm', 'mistral', 'gemini'].includes(args.app), {
    message: '--batch works only with the LLM apps: llm, mistral, gemini',
  });

  const parsed = schema.safeParse({
    texts: rawTexts,
    sourceLanguage: resolvedSourceLang,
    targetLanguage: resolvedTargetLang,
    app: resolvedApp,
    provider,
    model,
    llmUrl,
    httpUrl,
    batch,
    flex,
    isJson,
  });

  if (!parsed.success) {
    console.error('❌ Validation error:');
    parsed.error.issues.forEach((issue) => {
      console.error(`  - ${issue.message}`);
    });
    console.log('\nRun with --help for usage details.');
    process.exit(1);
  }

  return parsed.data;
}

/** Batch jobs are half price already; otherwise Flex unless --no-flex. */
const llmModeOf = (args: ParsedArgs): LlmMode => (args.batch ? 'batch' : args.flex ? 'flex' : 'standard');

async function runHttpTest(args: ParsedArgs): Promise<string[]> {
  const url = args.httpUrl;
  if (!url) {
    throw new Error('HTTP URL is not defined');
  }
  console.log(`📡 Sending HTTP POST to ${url}...`);

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sourceLanguage: args.sourceLanguage,
      targetLanguage: args.targetLanguage,
      texts: args.texts,
      translatorApp: args.app,
      llm: null,
      llmMode: llmModeOf(args),
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Translator HTTP service error (${response.status}): ${errorText}`);
  }

  const { translations } = z
    .strictObject({ translations: z.array(z.string()).length(args.texts.length) })
    .parse(await response.json());
  return translations;
}

async function runDirectTest(args: ParsedArgs): Promise<string[]> {
  let translator: ITranslator;

  if (args.app === 'mistral' || args.app === 'gemini' || args.app === 'llm') {
    // CLI flags replace the env values one by one; whatever is not given must be configured in env
    const provider = args.provider !== undefined
      ? args.provider
      : args.app === 'llm'
      ? configured('LLM_PROVIDER', args.app)
      : args.app;
    const model = args.model !== undefined ? args.model : configured('LLM_MODEL', args.app);
    const mode = llmModeOf(args);
    if (mode === 'flex' && provider === 'mistral') {
      console.warn('⚠️  Mistral has no Flex inference: it runs at the standard tier and price.');
    }
    const ask =
      args.llmUrl === undefined
        ? askLlm(mode, args.app)
        : mode === 'batch'
          ? batchLlm(args.llmUrl, configured('LLM_BATCH_POLL_INTERVAL_MS', args.app))
          : directLlm(args.llmUrl, mode);

    translator = new LLMAdapter({ llm: { provider, model }, ask });
  } else {
    translator = TranslatorFactory.getTranslator(args.app, null, 'standard');
  }

  return await translator.translate(args.texts, args.sourceLanguage, args.targetLanguage);
}

async function main() {
  const args = parseArgs();

  console.log(`\n🌐 Testing Translator Service`);
  console.log(`────────────────────────────────────────`);
  console.log(`  Source Lang: ${args.sourceLanguage}`);
  console.log(`  Target Lang: ${args.targetLanguage}`);
  console.log(`  Source/App:  ${args.app}`);
  console.log(`  Texts count: ${args.texts.length}`);
  if (args.model) console.log(`  Model:       ${args.model}`);
  if (args.provider) console.log(`  Provider:    ${args.provider}`);
  console.log(`  LLM mode:    ${llmModeOf(args)}`);
  if (args.httpUrl) console.log(`  Endpoint:    ${args.httpUrl}`);
  console.log(`────────────────────────────────────────\n`);

  const startTime = Date.now();

  try {
    const translations = args.httpUrl
      ? await runHttpTest(args)
      : await runDirectTest(args);

    const elapsedMs = Date.now() - startTime;

    if (args.isJson) {
      const output = args.texts.map((text, idx) => ({
        original: text,
        translation: translations[idx] !== undefined ? translations[idx] : null,
      }));
      console.log(JSON.stringify(output, null, 2));
      console.log(`\n⏱️  Elapsed: ${elapsedMs}ms`);
      return;
    }

    console.log(`✨ Translated ${translations.length} item(s) [${elapsedMs}ms]:\n`);

    args.texts.forEach((text, idx) => {
      const translated = translations[idx];
      console.log(`  ${idx + 1}. "\x1b[33m${text}\x1b[0m"`);
      console.log(`     ↳ "\x1b[32m${translated}\x1b[0m"\n`);
    });
  } catch (error: unknown) {
    const elapsedMs = Date.now() - startTime;
    console.error(`\n❌ Error after ${elapsedMs}ms:`, error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

main();
