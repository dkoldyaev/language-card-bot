import path from 'node:path';
import dotenv from 'dotenv';

// Load service-level .env first, then root .env if running from workspace
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config();

import { Agent, fetch as undiciFetch } from 'undici';
import { z } from 'zod';
import { LLMAdapter } from '../adapters/LLMAdapter';
import { DefinitionItemSchema } from '../core/contract';
import { askLlm, DefinerFactory } from '../core/DefinerFactory';
import { configured, env } from '../core/env';
import type { DefinerAppType, DefinitionItem, IDefiner, LlmMode } from '../core/IDefiner';
import { batchLlm } from '../core/llm_batch';
import { queuedLlm, startLlmWorker } from '../core/llm_queue';
import { type LanguageCode, LanguageCodeSchema } from '../types/language';

function printUsage() {
  console.log(`
Usage:
  npm run test:cli -- [options] [word...]
  npm run definer:cli -- [options] [word...]

Arguments:
  [word...]                     Word or phrase to define (can also use --word or -w)

Options:
  --word, -w <text>             Word or phrase to define. Repeat it to define several words at once
                                (their LLM requests share batch jobs with --batch)
  --language, --lang, -l <lang> Target language of definition (e.g. en, ru, es, fr)
  --app, --source, -a <type>    Definer app/source: 'mistral' | 'gemini' | 'mock' | 'freedictionary' | 'llm'
  --model, -m <model>           Override LLM model name
  --provider, -p <provider>     Override LLM provider ('mistral' | 'gemini' | 'mock')
  --llm-url <url>               Override LLM service URL (its generate endpoint, or its batches endpoint
                                with --batch)
  --batch                       Ask the LLM through provider batch jobs (half price, each may take up to
                                ~24 h) and wait for them; needs LLM_BATCHES_URL and
                                LLM_BATCH_POLL_INTERVAL_MS in this service's env (or of the running
                                service with --http). Without it every LLM request is a queued job
                                answered right away
  --no-flex                     Ask Gemini at the standard tier. By default the CLI uses Gemini Flex
                                inference: half price, but a request may take minutes. Mistral has no
                                Flex and always runs at the standard tier
  --url, --http [endpoint]      Send HTTP POST to running Definer service instead of direct execution
  --json, --raw                 Output result as raw JSON
  --help, -h                    Show this help message

Examples:
  # Direct test using FreeDictionary
  npm run definer:cli -- --word "ephemeral" --lang en --app freedictionary

  # Direct test using Mistral LLM
  npm run definer:cli -- --word "serendipity" --lang en --app mistral

  # Two words through provider batch jobs
  npm run definer:cli -- -w "bank" -w "take off" --lang en --app gemini --batch

  # Test running HTTP service
  npm run definer:cli -- --word "take off" --lang en --app mock --http
`);
}

interface ParsedArgs {
  words: string[];
  language: LanguageCode;
  app: DefinerAppType;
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

  const positional: string[] = [];
  const words: string[] = [];
  let language: string | undefined;
  let app: string | undefined;
  let model: string | undefined;
  let provider: string | undefined;
  let llmUrl: string | undefined;
  let httpUrl: string | undefined;
  let batch = false;
  let flex = true;
  let isJson = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];

    if (arg === '--word' || arg === '-w') {
      words.push(argv[++i]);
    } else if (arg === '--language' || arg === '--lang' || arg === '-l') {
      language = argv[++i];
    } else if (arg === '--app' || arg === '--source' || arg === '-a') {
      app = argv[++i];
    } else if (arg === '--model' || arg === '-m') {
      model = argv[++i];
    } else if (arg === '--provider' || arg === '-p') {
      provider = argv[++i];
    } else if (arg === '--llm-url') {
      llmUrl = argv[++i];
    } else if (arg === '--batch') {
      batch = true;
    } else if (arg === '--no-flex') {
      flex = false;
    } else if (arg === '--url') {
      httpUrl = argv[++i];
    } else if (arg === '--http') {
      const next = argv[i + 1];
      if (next && !next.startsWith('-')) {
        httpUrl = argv[++i];
      } else {
        httpUrl = `http://localhost:${env.PORT}/api/v1/define`;
      }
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

  const resolvedWords = (words.length > 0 ? words : [positional.join(' ')])
    .map((word) => (word ?? '').trim())
    .filter((word) => word.length > 0);
  const resolvedApp = app !== undefined ? app : (provider !== undefined ? provider : env.DEFINER_APP_TYPE);

  const validApps = ['mistral', 'gemini', 'mock', 'freedictionary', 'llm'] as const;
  const validProviders = ['mistral', 'gemini', 'mock'] as const;

  const schema = z
    .object({
      words: z.array(z.string()).min(1, 'Word/phrase to define is required (pass as argument or via --word/-w)'),
      language: LanguageCodeSchema,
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
    })
    .refine((args) => !(args.batch && args.app === 'mock'), { message: '--batch does not apply to the mock app: it uses no LLM' })
    .refine(() => words.length === 0 || positional.length === 0, {
      message: 'Pass words either via --word/-w or as arguments, not both',
    });

  const parsed = schema.safeParse({
    words: resolvedWords,
    language,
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

/** A batch-mode request is answered only when its batch jobs finish, which may take hours. */
const noTimeoutAgent = new Agent({ headersTimeout: 0, bodyTimeout: 0 });

async function runHttpTest(args: ParsedArgs): Promise<DefinitionItem[][]> {
  const url = args.httpUrl;
  if (!url) {
    throw new Error('HTTP URL is not defined');
  }
  console.log(`📡 Sending HTTP POST to ${url}...`);

  const response = await undiciFetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      language: args.language,
      texts: args.words,
      definerApp: args.app,
      llm: null,
      llmMode: llmModeOf(args),
    }),
    dispatcher: noTimeoutAgent,
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Definer HTTP service error (${response.status}): ${errorText}`);
  }

  const { definitions } = z
    .strictObject({ definitions: z.array(z.array(DefinitionItemSchema)).length(args.words.length) })
    .parse(await response.json());
  return definitions;
}

async function runDirectTest(args: ParsedArgs): Promise<DefinitionItem[][]> {
  let definer: IDefiner;
  // Direct-mode LLM requests go through the job queue; this process runs its worker for the duration of the test
  if (!args.batch) startLlmWorker();

  if (args.app === 'mistral' || args.app === 'gemini' || args.app === 'llm') {
    const provider = args.provider !== undefined
      ? args.provider
      : args.app === 'llm'
      ? configured('LLM_PROVIDER', args.app)
      : args.app;

    const model = args.model !== undefined ? args.model : configured('LLM_MODEL', args.app);
    const mode = llmModeOf(args);
    const ask =
      args.llmUrl === undefined
        ? askLlm(mode, args.app)
        : mode === 'batch'
          ? batchLlm(args.llmUrl, configured('LLM_BATCH_POLL_INTERVAL_MS', args.app))
          : queuedLlm(args.llmUrl, mode);

    definer = new LLMAdapter({ llm: { provider, model }, ask });
  } else {
    definer = DefinerFactory.getDefiner(args.app, null, llmModeOf(args));
  }

  return await definer.defineBatch(args.words, args.language);
}

function printDefinitions(definitions: DefinitionItem[]) {
  if (definitions.length === 0) {
    console.log('  (No definitions returned)');
    return;
  }
  definitions.forEach((d, index) => {
    const parts: string[] = [];
    if (d.partOfSpeech) parts.push(`\x1b[36m[${d.partOfSpeech}]\x1b[0m`);
    if (d.levels.length > 0) parts.push(`\x1b[33m[${d.levels.join(', ')}]\x1b[0m`);
    if (d.tags.length > 0) parts.push(`\x1b[90m(${d.tags.join(', ')})\x1b[0m`);

    const metaPrefix = parts.length > 0 ? `${parts.join(' ')} ` : '';
    console.log(`  ${index + 1}. ${metaPrefix}${d.text}`);
  });
}

async function main() {
  const args = parseArgs();

  console.log(`\n🔍 Testing Definer Service`);
  console.log(`────────────────────────────────────────`);
  console.log(`  Word${args.words.length > 1 ? 's' : ' '}:      ${args.words.join(', ')}`);
  console.log(`  Language:   ${args.language}`);
  console.log(`  Source/App: ${args.app}`);
  console.log(`  LLM mode:   ${llmModeOf(args)}`);
  if (args.model) console.log(`  Model:      ${args.model}`);
  if (args.provider) console.log(`  Provider:   ${args.provider}`);
  if (args.httpUrl) console.log(`  Endpoint:   ${args.httpUrl}`);
  console.log(`────────────────────────────────────────\n`);

  if (llmModeOf(args) === 'flex' && (args.provider ?? (args.app === 'mistral' ? 'mistral' : args.app === 'gemini' ? 'gemini' : env.LLM_PROVIDER)) === 'mistral') {
    console.warn('⚠️  Mistral has no Flex inference: it runs at the standard tier and price.');
  }

  const startTime = Date.now();

  try {
    const definitions = args.httpUrl
      ? await runHttpTest(args)
      : await runDirectTest(args);

    const elapsedMs = Date.now() - startTime;

    if (args.isJson) {
      const output = args.words.length === 1 ? definitions[0] : args.words.map((word, i) => ({ word, definitions: definitions[i] }));
      console.log(JSON.stringify(output, null, 2));
      console.log(`\n⏱️  Elapsed: ${elapsedMs}ms`);
      process.exit(0);
    }

    args.words.forEach((word, i) => {
      console.log(`✨ ${word}: ${definitions[i].length} definition(s)${i === 0 ? ` [${elapsedMs}ms]` : ''}:\n`);
      printDefinitions(definitions[i]);
      console.log('');
    });
    // The queue keeps Redis connections open
    process.exit(0);
  } catch (error: unknown) {
    const elapsedMs = Date.now() - startTime;
    const message = error instanceof Error ? error.message : error;
    console.error(`\n❌ Error after ${elapsedMs}ms:`, message);
    process.exit(1);
  }
}

main();
