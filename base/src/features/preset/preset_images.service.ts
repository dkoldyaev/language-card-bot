import { env } from '../../core/env';
import { type ImageProvider, providerFor, reportImageUses, saveFoundImages, searchCandidates } from '../image/image.service';
import {
  CANDIDATES_PER_QUERY,
  type FoundImage,
  MAX_SEARCH_ROUNDS,
  narrowWords,
  type PassModel,
  planImageQueries,
  QUERY_SETTINGS,
  REVIEW_SETTINGS,
  type ReviewItem,
  reviewFoundImages,
  type WordMeanings,
} from '../image/image_query.service';
import type { PresetDefItem, PresetWordItem } from './preset.type';

/** A bank that fails (down, or "too many requests" while learners' searches run too) gets this many tries per search. */
const SEARCH_ATTEMPTS = 4;

/** The LLM the picture passes of a preset run on: the one learners' pictures use, asked the way the preset's own stages are. */
export function presetImagesLlm(options: { batch: boolean; flex: boolean }): PassModel {
  return {
    provider: env.LLM_PROVIDER,
    model: env.LLM_MODEL,
    // Only Gemini has Flex; other providers are asked at the standard tier
    mode: options.batch ? 'batch' : options.flex && env.LLM_PROVIDER === 'gemini' ? 'flex' : 'standard',
  };
}

/**
 * Starts searches no faster than the image queue does (IMAGE_QUEUE_RATE_*), so a preset run
 * keeps to the banks' limits like learners' searches; the two share the bank, hence the retries.
 */
function pacedSearch(): (queries: string[], provider: ImageProvider) => Promise<FoundImage[]> {
  const gapMs = Math.ceil(env.IMAGE_QUEUE_RATE_DURATION_MS / env.IMAGE_QUEUE_RATE_MAX);
  let last = 0;
  return async (queries, provider) => {
    for (let attempt = 1; ; attempt++) {
      const wait = last + gapMs * attempt - Date.now();
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      last = Date.now();
      try {
        return await searchCandidates(queries, { provider, perQuery: CANDIDATES_PER_QUERY });
      } catch (error) {
        if (attempt === SEARCH_ATTEMPTS) throw error;
        console.error(`Preset image search ${JSON.stringify(queries)} failed (try ${attempt}):`, error);
      }
    }
  };
}

interface Target {
  /** The key the passes know the meaning by; preset definitions have no rows, so it is its place in the run. */
  id: number;
  def: PresetDefItem;
}

export interface PresetImagesResult {
  /** Definitions searched for in this run. */
  searched: number;
  /** Of them, the ones that got at least one picture. */
  withImages: number;
  /** Of them, the ones left without `images` because a pass or a bank failed; another run tries them again. */
  failed: number;
}

/**
 * Finds pictures for the preset definitions that have no `images` yet, the way a learner's meanings
 * get theirs (writer and check, searches, review with the critic's retry), and saves them as Image
 * rows. Sets `images` on each definition it finished: the ids found, or [] when no photo fits.
 */
export async function findPresetImages(options: {
  items: PresetWordItem[];
  language: string;
  llm: PassModel;
  log: (message: string) => void;
}): Promise<PresetImagesResult> {
  const { items, language, llm, log } = options;

  const targets: Target[] = [];
  const words: WordMeanings[] = [];
  for (const item of items) {
    const meanings = item.definitions.map((def) => {
      const id = targets.length + 1;
      targets.push({ id, def });
      return { definitionId: id, text: def.text, def };
    });
    const targetIds = meanings.filter((m) => m.def.images === undefined).map((m) => m.definitionId);
    if (targetIds.length > 0) {
      words.push({ word: item.word, language, meanings: meanings.map(({ definitionId, text }) => ({ definitionId, text })), targetIds });
    }
  }
  const byId = new Map(targets.map((t) => [t.id, t.def]));
  const pending = words.flatMap((w) => w.targetIds);
  const result: PresetImagesResult = { searched: pending.length, withImages: 0, failed: 0 };
  if (pending.length === 0) return result;

  log(`Finding pictures for ${pending.length} definition(s) (${llm.provider}:${llm.model}, ${llm.mode})...`);
  const search = pacedSearch();

  for (let start = 0; start < pending.length; start += env.IMAGE_QUERY_BATCH_SIZE) {
    const chunk = new Set(pending.slice(start, start + env.IMAGE_QUERY_BATCH_SIZE));
    const chunkWords = narrowWords(words, (id) => chunk.has(id));
    try {
      const { plan } = await planImageQueries(chunkWords, QUERY_SETTINGS, { check: true, llm });

      let round = 1;
      let items: ReviewItem[] = [];
      for (const id of chunk) {
        const planned = plan[id];
        if (!planned || planned.kind === 'none' || planned.queries.length === 0) {
          (byId.get(id) as PresetDefItem).images = [];
          continue;
        }
        const candidates = await search(planned.queries, providerFor(planned.kind));
        if (candidates.length === 0) {
          (byId.get(id) as PresetDefItem).images = [];
          continue;
        }
        items.push({ definitionId: id, kind: planned.kind, queries: planned.queries, candidates });
      }

      while (items.length > 0) {
        const reviewWords = narrowWords(chunkWords, (id) => items.some((item) => item.definitionId === id));
        const settings = { ...REVIEW_SETTINGS, retry: REVIEW_SETTINGS.retry && round < MAX_SEARCH_ROUNDS };
        const { reviewed } = await reviewFoundImages(reviewWords, items, settings, QUERY_SETTINGS, llm);
        const retries: ReviewItem[] = [];
        for (const item of items) {
          const def = byId.get(item.definitionId) as PresetDefItem;
          const { keep, retryQueries } = reviewed[item.definitionId];
          const provider = providerFor(item.kind as 'object' | 'scene');
          if (keep.length > 0) {
            const saved = await saveFoundImages(keep, provider);
            await reportImageUses(provider, keep);
            def.images = saved.map((image) => image.id);
            if (saved.length > 0) result.withImages++;
            continue;
          }
          const candidates = retryQueries.length > 0 ? await search(retryQueries, provider) : [];
          if (candidates.length === 0) {
            def.images = [];
            continue;
          }
          retries.push({ ...item, queries: [...item.queries, ...retryQueries], candidates });
        }
        items = retries;
        round++;
      }
    } catch (error) {
      // The preset is still worth saving; its unfinished definitions keep no `images` for a later run
      const failed = [...chunk].filter((id) => byId.get(id)?.images === undefined).length;
      result.failed += failed;
      log(`Pictures for ${failed} definition(s) failed and are left for a later run: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  log(`Pictures found for ${result.withImages} of ${result.searched} definition(s)${result.failed > 0 ? `, ${result.failed} failed` : ''}.`);
  return result;
}
