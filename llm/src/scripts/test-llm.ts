import path from 'node:path';
import dotenv from 'dotenv';

// Load service-level .env first, then root .env if running from workspace
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config();

import { z } from 'zod';
import { env } from '../core/env';
import {
  type BatchRequestResult,
  type BatchStatus,
  findStrictSchemaViolations,
  type JsonSchema,
  type LLMProviderType,
  type ServiceTier,
} from '../core/ILLMProvider';
import { LLMProviderFactory } from '../core/LLMProviderFactory';

/** How often a running batch job is checked. */
const BATCH_POLL_INTERVAL_MS = 5000;

function printUsage() {
  console.log(`
Usage:
  npm run test:cli -- [options] [prompt...]
  npm run llm:cli -- [options] [prompt...]

Arguments:
  [prompt...]                           Prompt text (or use --prompt/-p)

Options:
  --prompt, -p <text>                   Prompt to send to LLM. Repeat it to send several prompts: they run
                                        one after another, or as one batch job with --batch
  --provider <type>                     Provider: 'mistral' | 'gemini' | 'mock'
  --model, -m <model>                   Model identifier (e.g. open-mistral-nemo, gemini-1.5-flash)
  --format, --json-format, -f <schema>  Required strict JSON Schema of the answer (every object: all properties
                                        required, additionalProperties false)
  --batch                               Send the prompts as one provider batch job (half price, may take up
                                        to ~24 h) and wait for its results
  --no-flex                             Ask Gemini at the standard tier. By default the CLI uses Gemini Flex
                                        inference: half price, but a request may take minutes. Mistral has
                                        no Flex and always runs at the standard tier. Batch jobs have no tiers
  --batch-id <id>                       Wait for an already submitted batch job and print its results
                                        (needs --provider; no prompt, model or format)
  --url, --http [endpoint]              Send HTTP requests to a running LLM service instead of direct execution.
                                        The endpoint is /api/v1/generate, or /api/v1/batches with --batch/--batch-id
  --help, -h                            Show this help message

Examples:
  # Direct test using Mistral
  npm run llm:cli -- --provider mistral --model open-mistral-nemo --prompt "List 3 colors" --format '{"type":"object","properties":{"colors":{"type":"array","items":{"type":"string"}}},"required":["colors"],"additionalProperties":false}'

  # Direct test using Mock provider
  npm run llm:cli -- --provider mock --model mock --prompt "Hello" --format '{"type":"object","properties":{"message":{"type":"string"}},"required":["message"],"additionalProperties":false}'

  # Two prompts as one batch job of the running HTTP service
  npm run llm:cli -- --provider mock --model mock -p "Hello" -p "Bye" --format '{"type":"object","properties":{"message":{"type":"string"}},"required":["message"],"additionalProperties":false}' --batch --http

  # Test running HTTP service
  npm run llm:cli -- --provider mock --model mock --prompt "Hello" --format '{"type":"object","properties":{"message":{"type":"string"}},"required":["message"],"additionalProperties":false}' --http
`);
}

type ParsedArgs =
  | {
      kind: 'generate' | 'batch';
      prompts: string[];
      provider: LLMProviderType;
      model: string;
      jsonSchema: JsonSchema;
      serviceTier: ServiceTier;
      httpUrl: string | undefined;
    }
  | { kind: 'resume'; batchId: string; provider: LLMProviderType; httpUrl: string | undefined };

const validProviders = ['mistral', 'gemini', 'mock'] as const;

function fail(lines: string[]): never {
  console.error('❌ Validation error:');
  for (const line of lines) console.error(`  - ${line}`);
  console.log('\nRun with --help for usage details.');
  process.exit(1);
}

function parseArgs(): ParsedArgs {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    printUsage();
    process.exit(0);
  }

  const positional: string[] = [];
  const prompts: string[] = [];
  let provider: string | undefined;
  let model: string | undefined;
  let format: string | undefined;
  let batch = false;
  let flex = true;
  let batchId: string | undefined;
  let httpUrl: string | undefined;
  let httpDefault = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];

    if (arg === '--prompt' || arg === '-p') {
      prompts.push(argv[++i]);
    } else if (arg === '--provider') {
      provider = argv[++i];
    } else if (arg === '--model' || arg === '-m') {
      model = argv[++i];
    } else if (arg === '--format' || arg === '--json-format' || arg === '-f') {
      format = argv[++i];
    } else if (arg === '--batch') {
      batch = true;
    } else if (arg === '--no-flex') {
      flex = false;
    } else if (arg === '--batch-id') {
      batchId = argv[++i];
    } else if (arg === '--url') {
      httpUrl = argv[++i];
    } else if (arg === '--http') {
      const next = argv[i + 1];
      if (next && !next.startsWith('-')) {
        httpUrl = argv[++i];
      } else {
        httpDefault = true;
      }
    } else if (!arg.startsWith('-')) {
      positional.push(arg);
    } else {
      console.error(`Unknown option: ${arg}`);
      printUsage();
      process.exit(1);
    }
  }

  if (httpDefault) {
    httpUrl = `http://localhost:${env.PORT}/api/v1/${batch || batchId !== undefined ? 'batches' : 'generate'}`;
  }
  const resolvedProvider = provider !== undefined ? provider : process.env.LLM_PROVIDER;
  const providerResult = z.enum(validProviders).safeParse(resolvedProvider);
  if (!providerResult.success) {
    fail([`Invalid provider "${resolvedProvider}". Must be one of: ${validProviders.join(', ')}`]);
  }

  if (batchId !== undefined) {
    if (batch || !flex || prompts.length > 0 || positional.length > 0 || model !== undefined || format !== undefined) {
      fail(['--batch-id takes only --provider and --url/--http: the job already has its prompts and model']);
    }
    if (batchId.trim().length === 0) fail(['--batch-id needs the id of a batch job']);
    return { kind: 'resume', batchId, provider: providerResult.data, httpUrl };
  }

  if (prompts.length > 0 && positional.length > 0) {
    fail(['Pass the prompt either via --prompt/-p or as arguments, not both']);
  }
  const resolvedPrompts = (prompts.length > 0 ? prompts : [positional.join(' ')]).map((p) => (p ?? '').trim());
  const resolvedModel = model !== undefined ? model : process.env.LLM_MODEL;
  const resolvedFormat = format !== undefined ? format : process.env.LLM_JSON_FORMAT;

  const schema = z.object({
    prompts: z.array(z.string().min(1, 'Prompt is required (pass via --prompt/-p or as arguments)')),
    model: z.string().min(1, 'Model is required (pass via --model/-m or LLM_MODEL in .env)'),
    jsonFormat: z.string().min(1, 'Format is required (pass via --format/-f or LLM_JSON_FORMAT in .env)'),
  });
  const parsed = schema.safeParse({ prompts: resolvedPrompts, model: resolvedModel, jsonFormat: resolvedFormat });
  if (!parsed.success) {
    fail(parsed.error.issues.map((issue) => issue.message));
  }

  let jsonSchema: unknown;
  try {
    jsonSchema = JSON.parse(parsed.data.jsonFormat);
  } catch (err: unknown) {
    console.error(`❌ --format is not JSON: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
  const violations = findStrictSchemaViolations(jsonSchema);
  if (violations.length > 0) {
    console.error('❌ --format is not a strict JSON Schema:');
    violations.forEach((violation) => {
      console.error(`  - ${violation}`);
    });
    process.exit(1);
  }

  return {
    kind: batch ? 'batch' : 'generate',
    prompts: parsed.data.prompts,
    provider: providerResult.data,
    model: parsed.data.model,
    jsonSchema: jsonSchema as JsonSchema,
    // Only Gemini has Flex inference
    serviceTier: flex && providerResult.data === 'gemini' ? 'flex' : 'standard',
    httpUrl,
  };
}

async function httpJson(url: string, init: RequestInit | undefined): Promise<unknown> {
  const response = await fetch(url, init);
  if (!response.ok) {
    throw new Error(`LLM HTTP service error (${response.status}): ${await response.text()}`);
  }
  return response.json();
}

/** Asks for one answer at the standard tier, over HTTP or from the provider directly. */
async function generateOne(
  args: Extract<ParsedArgs, { kind: 'generate' | 'batch' }>,
  prompt: string
): Promise<unknown> {
  if (!args.httpUrl) {
    return LLMProviderFactory.getProvider(args.provider).generate({
      prompt,
      model: args.model,
      jsonSchema: args.jsonSchema,
      serviceTier: args.serviceTier,
    });
  }
  const body = await httpJson(args.httpUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt,
      provider: args.provider,
      model: args.model,
      jsonSchema: args.jsonSchema,
      serviceTier: args.serviceTier,
    }),
  });
  return z.strictObject({ data: z.unknown() }).parse(body).data;
}

async function submitBatch(args: Extract<ParsedArgs, { kind: 'generate' | 'batch' }>): Promise<string> {
  const requests = args.prompts.map((prompt) => ({ prompt, jsonSchema: args.jsonSchema }));
  if (!args.httpUrl) {
    return LLMProviderFactory.getProvider(args.provider).createBatch(args.model, requests);
  }
  const body = await httpJson(args.httpUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: args.provider, model: args.model, requests }),
  });
  return z.strictObject({ id: z.string().min(1) }).parse(body).id;
}

async function batchStatus(provider: LLMProviderType, httpUrl: string | undefined, id: string): Promise<BatchStatus> {
  if (!httpUrl) {
    return LLMProviderFactory.getProvider(provider).getBatch(id);
  }
  const url = `${httpUrl}/${encodeURIComponent(id)}?${new URLSearchParams({ provider })}`;
  return (await httpJson(url, undefined)) as BatchStatus;
}

/** Polls the batch job until it is done; results follow the request order. */
async function waitForBatch(provider: LLMProviderType, httpUrl: string | undefined, id: string): Promise<BatchRequestResult[]> {
  const startedAt = Date.now();
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, BATCH_POLL_INTERVAL_MS));
    const status = await batchStatus(provider, httpUrl, id);
    const seconds = Math.round((Date.now() - startedAt) / 1000);
    if (status.state === 'failed') throw new Error(`Batch job ${id} failed after ${seconds}s: ${status.error}`);
    if (status.state === 'succeeded') return status.results;
    console.log(`⏳ Batch job ${id} still running (${seconds}s)...`);
  }
}

function printResults(results: BatchRequestResult[]): boolean {
  let allSucceeded = true;
  results.forEach((result, i) => {
    if (results.length > 1) console.log(`[${i + 1}/${results.length}]`);
    if ('error' in result) {
      allSucceeded = false;
      console.log(`❌ ${result.error}\n`);
    } else {
      console.log(`${JSON.stringify(result.data, null, 2)}\n`);
    }
  });
  return allSucceeded;
}

async function main() {
  const args = parseArgs();

  console.log(`\n🤖 Testing LLM Service`);
  console.log(`────────────────────────────────────────`);
  console.log(`  Provider:   ${args.provider}`);
  if (args.kind === 'resume') {
    console.log(`  Batch job:  ${args.batchId}`);
  } else {
    console.log(`  Model:      ${args.model}`);
    console.log(`  Mode:       ${args.kind === 'batch' ? 'batch job' : `generate [${args.serviceTier}]`}`);
    args.prompts.forEach((prompt, i) => {
      console.log(`  Prompt${args.prompts.length > 1 ? ` ${i + 1}` : ''}:${args.prompts.length > 1 ? '   ' : '     '}${prompt}`);
    });
    console.log(`  Schema:     ${JSON.stringify(args.jsonSchema)}`);
  }
  if (args.httpUrl) console.log(`  Endpoint:   ${args.httpUrl}`);
  console.log(`────────────────────────────────────────\n`);

  if (args.kind === 'generate' && args.provider === 'mistral' && !process.argv.includes('--no-flex')) {
    console.warn('⚠️  Mistral has no Flex inference: it runs at the standard tier and price.');
  }

  const startTime = Date.now();

  try {
    let results: BatchRequestResult[];
    if (args.kind === 'generate') {
      results = [];
      for (const prompt of args.prompts) {
        results.push({ data: await generateOne(args, prompt) });
      }
    } else {
      const id = args.kind === 'resume' ? args.batchId : await submitBatch(args);
      if (args.kind === 'batch') console.log(`📦 Batch job ${id} submitted; waiting for it (resume with --batch-id ${id})...`);
      results = await waitForBatch(args.provider, args.httpUrl, id);
    }

    const elapsedMs = Date.now() - startTime;
    console.log(`✨ Result [${elapsedMs}ms]:\n`);
    if (!printResults(results)) process.exit(1);
  } catch (error: unknown) {
    const elapsedMs = Date.now() - startTime;
    const message = error instanceof Error ? error.message : error;
    console.error(`\n❌ Error after ${elapsedMs}ms:`, message);
    process.exit(1);
  }
}

main();
