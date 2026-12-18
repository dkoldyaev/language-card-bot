import path from 'node:path';
import dotenv from 'dotenv';

// Load base .env and root .env
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config();

import { z } from 'zod';
import { env } from '../core/env';
import { fetchImagesFromGenerator, type ImageProvider, providerFor } from '../features/image/image.service';
import type { GeneratedImage } from '../features/image/image.type';
import {
  keepSearchableQueries,
  loadWordMeanings,
  type PhotoKind,
  planImageQueries,
  QUERY_SETTINGS,
  type WordMeanings,
} from '../features/image/image_query.service';

function printUsage() {
  console.log(`
Shows the image searches the LLM writes for the meanings of a word (writer pass, then the check)
and what the image provider returns for them, before the photo review. Nothing is saved;
src/scripts/image-eval.ts runs the whole pipeline, review included.

Usage:
  npm run image:cli -- -w <word> -l <language> [options] <meaning> [<meaning> ...]
  npm run image:cli -- --definition-ids <id,id,...> [options]

Options:
  --word, -w <word>             The word; every quoted meaning after the options is one of its meanings
  --language, -l <code>         Language of the word, e.g. en, es
  --definition-ids <ids>        Plan for these saved definitions, with all meanings of their words as context
  --queries, -q <q1,q2>         Skip the LLM and search with these queries (one meaning only)
  --provider, -p <provider>     Image provider: mock | unsplash | pexels | pixabay | wikimedia
                                (default for this run: IMAGE_OBJECT_PROVIDER or IMAGE_SCENE_PROVIDER,
                                by the kind of photo the writer chose)
  --no-search                   Only plan the searches, do not ask the image provider
  --batch                       Ask the writer and the check through provider batch jobs (half price,
                                each may take up to ~24 h) and wait for them
  --no-flex                     Ask Gemini at the standard tier. By default the CLI uses Gemini Flex
                                inference: half price, but a request may take minutes. Mistral has
                                no Flex and always runs at the standard tier
  --json                        Output result as JSON
  --help, -h                    Show this help message

Examples:
  npm run image:cli -- -w bank -l en "an institution that keeps money" "the land alongside a river"
  npm run image:cli -- -w esposas -l es -p pixabay "Pulseras metálicas para sujetar a un detenido"
  npm run image:cli -- --definition-ids 812,813,814 --no-search
  npm run image:cli -- --definition-ids 812,813,814 --no-search --batch
`);
}

const ArgsSchema = z
  .object({
    word: z.string().min(1).optional(),
    language: z.string().min(2).optional(),
    meanings: z.array(z.string().min(1)),
    definitionIds: z.array(z.int().positive()).optional(),
    queries: z.array(z.string()).optional(),
    provider: z.enum(['mock', 'unsplash', 'pexels', 'pixabay', 'wikimedia']).optional(),
    search: z.boolean(),
    batch: z.boolean(),
    flex: z.boolean(),
    json: z.boolean(),
  })
  .superRefine((args, ctx) => {
    if (args.queries && args.batch) {
      ctx.addIssue({ code: 'custom', message: '--queries skips the LLM, so --batch does not apply' });
    }
    if (args.definitionIds) {
      if (args.meanings.length > 0 || args.word) {
        ctx.addIssue({ code: 'custom', message: 'use either --definition-ids or a word with its meanings' });
      }
      return;
    }
    if (!args.word || !args.language || args.meanings.length === 0) {
      ctx.addIssue({ code: 'custom', message: 'a word (-w), its language (-l) and at least one meaning are required' });
    }
    if (args.queries && args.meanings.length !== 1) {
      ctx.addIssue({ code: 'custom', message: '--queries works with exactly one meaning' });
    }
  });
type Args = z.infer<typeof ArgsSchema>;

function parseArgs(): Args {
  const argv = process.argv.slice(2);
  const raw: Record<string, unknown> = { meanings: [], search: true, batch: false, flex: true, json: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      printUsage();
      process.exit(0);
    } else if (arg === '--word' || arg === '-w') {
      raw.word = argv[++i];
    } else if (arg === '--language' || arg === '-l') {
      raw.language = argv[++i];
    } else if (arg === '--definition-ids') {
      raw.definitionIds = argv[++i].split(',').map((id) => Number(id.trim()));
    } else if (arg === '--queries' || arg === '-q') {
      raw.queries = argv[++i].split(',').map((q) => q.trim());
    } else if (arg === '--provider' || arg === '-p') {
      raw.provider = argv[++i];
    } else if (arg === '--no-search') {
      raw.search = false;
    } else if (arg === '--batch') {
      raw.batch = true;
    } else if (arg === '--no-flex') {
      raw.flex = false;
    } else if (arg === '--json') {
      raw.json = true;
    } else if (!arg.startsWith('-')) {
      (raw.meanings as string[]).push(arg);
    } else {
      console.error(`Unknown option: ${arg}`);
      printUsage();
      process.exit(1);
    }
  }

  const parsed = ArgsSchema.safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) console.error(`❌ ${issue.path.join('.')}: ${issue.message}`);
    printUsage();
    process.exit(1);
  }
  return parsed.data;
}

/** The meanings given on the command line, numbered 1..n in place of definition ids. */
function wordFromArgs(args: Args): WordMeanings[] {
  const meanings = args.meanings.map((text, i) => ({ definitionId: i + 1, text }));
  return [
    {
      word: args.word as string,
      language: args.language as string,
      meanings,
      targetIds: meanings.map((m) => m.definitionId),
    },
  ];
}

interface MeaningReport {
  id: number;
  word: string;
  meaning: string;
  kind: PhotoKind;
  picture: string | null;
  proposed: string[];
  checks: Array<{ query: string; verdict: string; reason: string }>;
  queries: string[];
  images: Record<string, GeneratedImage[]>;
}

async function main() {
  const args = parseArgs();
  const providerOf = (report: MeaningReport): ImageProvider =>
    args.provider ?? (report.kind === 'none' ? env.IMAGE_OBJECT_PROVIDER : providerFor(report.kind));
  const words = args.definitionIds ? await loadWordMeanings(args.definitionIds) : wordFromArgs(args);

  const reports: MeaningReport[] = [];
  if (args.queries) {
    const [entry] = words;
    reports.push({
      id: 1,
      word: entry.word,
      meaning: entry.meanings[0].text,
      kind: 'object',
      picture: null,
      proposed: [],
      checks: [],
      queries: keepSearchableQueries(args.queries, QUERY_SETTINGS),
      images: {},
    });
  } else {
    // Batch jobs are half price already; otherwise Flex unless --no-flex
    const mode = args.batch ? 'batch' : args.flex ? 'flex' : 'standard';
    if (mode === 'flex' && env.LLM_PROVIDER === 'mistral') {
      console.error('⚠️  Mistral has no Flex inference: the writer and the check run at the standard tier and price.');
    }
    const plan = await planImageQueries(words, QUERY_SETTINGS, {
      check: true,
      llm: { provider: env.LLM_PROVIDER, model: env.LLM_MODEL, mode },
    });
    for (const entry of words) {
      for (const id of entry.targetIds) {
        const written = plan.writer.meanings.find((m) => m.id === id);
        const checked = plan.check?.meanings.find((m) => m.id === id);
        reports.push({
          id,
          word: entry.word,
          meaning: entry.meanings.find((m) => m.definitionId === id)?.text ?? '',
          kind: plan.plan[id]?.kind ?? 'none',
          picture: written?.picture ?? null,
          proposed: written?.queries ?? [],
          checks: checked?.checks ?? [],
          queries: plan.plan[id]?.queries ?? [],
          images: {},
        });
      }
    }
  }

  if (args.search) {
    for (const report of reports) {
      if (report.queries.length === 0 || report.kind === 'none') continue;
      const groups = await fetchImagesFromGenerator(report.queries, { provider: providerOf(report), perQuery: 3 });
      report.queries.forEach((query, i) => {
        report.images[query] = groups[i] ?? [];
      });
    }
  }

  if (args.json) {
    // process.exit would cut off output still waiting for a pipe
    process.stdout.write(`${JSON.stringify({ meanings: reports }, null, 2)}\n`, () => process.exit(0));
    return;
  }

  for (const report of reports) {
    console.log(`\n[${report.id}] ${report.word}: ${report.meaning}`);
    console.log(`  kind:     ${report.kind}${report.kind === 'none' ? '' : ` (searched on ${providerOf(report)})`}`);
    if (report.picture) console.log(`  picture:  ${report.picture}`);
    if (report.proposed.length > 0) console.log(`  proposed: ${report.proposed.join(' | ')}`);
    for (const check of report.checks) {
      console.log(`  check:    "${check.query}" → ${check.verdict} (${check.reason})`);
    }
    console.log(`  final:    ${report.queries.length > 0 ? report.queries.join(' | ') : 'none'}`);
    for (const [query, images] of Object.entries(report.images)) {
      console.log(`  "${query}":`);
      for (const image of images) {
        const license = image.license === null ? '' : `, ${image.license}`;
        console.log(`    ${image.pageUrl}  (by ${image.authorName} on ${image.providerName}${license})`);
      }
    }
  }
  console.log('');
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
