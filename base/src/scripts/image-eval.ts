import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config();

import { env } from '../core/env';
import { fetchImagesFromGenerator, type ImageProvider } from '../features/image/image.service';
import {
  type FoundImage,
  loadWordMeanings,
  type PhotoKind,
  planImageQueries,
  type QuerySettings,
  type ReviewItem,
  type ReviewSettings,
  reviewFoundImages,
  targetIdsOf,
} from '../features/image/image_query.service';

/**
 * Runs the picture pipeline for a fixed set of saved meanings under one set of settings and prints
 * what each meaning ended up with, as JSON, for comparing settings. Nothing is saved.
 * Image-bank requests are paced to stay well inside the banks' rate limits.
 */

function usage(): never {
  console.error(`Usage: npm run image:eval -- --ids <id,...> [options]
  --max-words <n>          Words per search (default 3)
  --max-queries <n>        Searches per meaning (default 2)
  --no-scenes              Actions and feelings get no photo
  --no-check               Skip the check of the searches
  --per-query <n>          Photos asked for per search (default 10)
  --no-review              Keep the first photos found instead of reviewing them
  --no-retry               The review does not write new searches
  --object-provider <p>    Bank for object photos (default pixabay)
  --scene-provider <p>     Bank for scene photos (default pixabay)
  --batch <n>              Meanings per LLM call (default 20)
  --model <m>              Mistral model of the writer and the check (default LLM_MODEL)
  --review-model <m>       Mistral model of the review (default LLM_MODEL)`);
  process.exit(1);
}

const PROVIDERS = ['mock', 'unsplash', 'pexels', 'pixabay', 'wikimedia'] as const;

interface Options {
  ids: number[];
  query: QuerySettings;
  review: ReviewSettings | null;
  check: boolean;
  perQuery: number;
  providers: Record<Exclude<PhotoKind, 'none'>, ImageProvider>;
  batch: number;
  model: string;
  reviewModel: string;
}

function parse(): Options {
  const argv = process.argv.slice(2);
  const o: Options = {
    ids: [],
    query: { maxWords: 3, maxQueries: 2, scenes: true },
    review: { maxImages: 3, retry: true },
    check: true,
    perQuery: 10,
    providers: { object: 'pixabay', scene: 'pixabay' },
    batch: 20,
    model: env.LLM_MODEL,
    reviewModel: env.LLM_MODEL,
  };
  const provider = (value: string): ImageProvider => {
    if (!(PROVIDERS as readonly string[]).includes(value)) usage();
    return value as ImageProvider;
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => argv[++i] ?? usage();
    if (arg === '--ids') o.ids = next().split(',').map(Number);
    else if (arg === '--max-words') o.query.maxWords = Number(next());
    else if (arg === '--max-queries') o.query.maxQueries = Number(next());
    else if (arg === '--no-scenes') o.query.scenes = false;
    else if (arg === '--no-check') o.check = false;
    else if (arg === '--per-query') o.perQuery = Number(next());
    else if (arg === '--no-review') o.review = null;
    else if (arg === '--no-retry' && o.review) o.review.retry = false;
    else if (arg === '--object-provider') o.providers.object = provider(next());
    else if (arg === '--scene-provider') o.providers.scene = provider(next());
    else if (arg === '--batch') o.batch = Number(next());
    else if (arg === '--model') o.model = next();
    else if (arg === '--review-model') o.reviewModel = next();
    else usage();
  }
  if (o.ids.length === 0 || o.ids.some((id) => !Number.isInteger(id))) usage();
  return o;
}

/** Least time between two searches per bank: Pixabay allows 100 a minute, Unsplash 50 an hour in demo mode. */
const MIN_GAP_MS: Record<ImageProvider, number> = { mock: 0, pexels: 20_000, pixabay: 1_000, unsplash: 75_000, wikimedia: 2_000 };
const lastSearch = new Map<ImageProvider, number>();
let searches = 0;

/** One search per request, so the pace is per bank request; repeated searches come from the image-generator cache. */
async function search(query: string, provider: ImageProvider, perQuery: number): Promise<FoundImage[]> {
  const wait = (lastSearch.get(provider) ?? 0) + MIN_GAP_MS[provider] - Date.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastSearch.set(provider, Date.now());
  searches++;
  // A bank's own outage (500, timeout) passes after a while; a 429 would mean the pace above is wrong
  for (let attempt = 1; ; attempt++) {
    try {
      const [found] = await fetchImagesFromGenerator([query], { provider, perQuery });
      return found.map((image) => ({ ...image, query }));
    } catch (error) {
      if (attempt === 4 || String(error).includes('(429)')) throw error;
      console.error(`Search "${query}" failed, retrying in ${15 * attempt}s: ${String(error).slice(0, 120)}`);
      await new Promise((resolve) => setTimeout(resolve, 15_000 * attempt));
    }
  }
}

async function searchAll(queries: string[], provider: ImageProvider, perQuery: number): Promise<FoundImage[]> {
  const seen = new Set<string>();
  const result: FoundImage[] = [];
  for (const query of queries) {
    for (const image of await search(query, provider, perQuery)) {
      if (seen.has(image.pageUrl)) continue;
      seen.add(image.pageUrl);
      result.push(image);
    }
  }
  return result;
}

interface Report {
  id: number;
  word: string;
  meaning: string;
  kind: PhotoKind;
  picture: string;
  queries: string[];
  retryQueries: string[];
  notes: string[];
  candidates: number;
  images: Array<{ url: string; description: string; query: string; provider: string }>;
}

async function main() {
  const o = parse();
  const started = Date.now();
  const allWords = await loadWordMeanings(o.ids);
  const reports: Report[] = [];

  // Batches of meanings, the way the queue makes them
  const ids = targetIdsOf(allWords);
  for (let start = 0; start < ids.length; start += o.batch) {
    const chunk = new Set(ids.slice(start, start + o.batch));
    const words = allWords
      .map((w) => ({ ...w, targetIds: w.targetIds.filter((id) => chunk.has(id)) }))
      .filter((w) => w.targetIds.length > 0);

    const { plan, writer } = await planImageQueries(words, o.query, {
      check: o.check,
      llm: { provider: env.LLM_PROVIDER, model: o.model },
    });

    const items: ReviewItem[] = [];
    for (const id of chunk) {
      const planned = plan[id];
      const entry = words.find((w) => w.targetIds.includes(id));
      const report: Report = {
        id,
        word: entry?.word ?? '',
        meaning: entry?.meanings.find((m) => m.definitionId === id)?.text ?? '',
        kind: planned.kind,
        picture: writer.meanings.find((m) => m.id === id)?.picture ?? '',
        queries: planned.queries,
        retryQueries: [],
        notes: [],
        candidates: 0,
        images: [],
      };
      reports.push(report);
      if (planned.kind === 'none' || planned.queries.length === 0) continue;
      const candidates = await searchAll(planned.queries, o.providers[planned.kind], o.review ? o.perQuery : 3);
      report.candidates = candidates.length;
      if (o.review) {
        items.push({ definitionId: id, kind: planned.kind, queries: planned.queries, candidates });
      } else {
        report.images = candidates.slice(0, 3).map((c) => ({ url: c.url, description: c.description, query: c.query, provider: c.providerName }));
      }
    }

    if (o.review && items.length > 0) {
      const reviewLlm = { provider: env.LLM_PROVIDER, model: o.reviewModel };
      const { reviewed, answer } = await reviewFoundImages(words, items, o.review, o.query, reviewLlm);
      const retryItems: ReviewItem[] = [];
      for (const item of items) {
        const report = reports.find((r) => r.id === item.definitionId) as Report;
        report.notes.push(JSON.stringify(answer.meanings.find((m) => m.id === item.definitionId)?.photos ?? []));
        const { keep, retryQueries } = reviewed[item.definitionId];
        report.images = keep.map((c) => ({ url: c.url, description: c.description, query: c.query, provider: c.providerName }));
        if (keep.length === 0 && retryQueries.length > 0) {
          report.retryQueries = retryQueries;
          const candidates = await searchAll(retryQueries, o.providers[item.kind as 'object' | 'scene'], o.perQuery);
          report.candidates += candidates.length;
          retryItems.push({ ...item, queries: [...item.queries, ...retryQueries], candidates });
        }
      }
      if (retryItems.length > 0) {
        const second = await reviewFoundImages(words, retryItems, { ...o.review, retry: false }, o.query, reviewLlm);
        for (const item of retryItems) {
          const report = reports.find((r) => r.id === item.definitionId) as Report;
          report.notes.push(JSON.stringify(second.answer.meanings.find((m) => m.id === item.definitionId)?.photos ?? []));
          report.images = second.reviewed[item.definitionId].keep.map((c) => ({
            url: c.url,
            description: c.description,
            query: c.query,
            provider: c.providerName,
          }));
        }
      }
    }
  }

  const summary = {
    meanings: reports.length,
    withImages: reports.filter((r) => r.images.length > 0).length,
    searches,
    seconds: Math.round((Date.now() - started) / 1000),
  };
  process.stdout.write(`${JSON.stringify({ options: o, summary, reports }, null, 2)}\n`, () => process.exit(0));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
