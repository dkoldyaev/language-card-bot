
import { type Job, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { env } from '../../core/env';
import { appEvents, Events } from '../../core/events';
import { prisma } from '../../prisma';
import { type LanguageCode, SUPPORTED_LANGUAGES } from '../../types/language';
import { invalidateDashboardCache } from '../dashboard/dashboard.service';
import { publishEvent } from '../event_bus/event_bus.service';
import type {
  DictionaryAddDefinitionsFailedEvent,
  DictionaryAddDefinitionsReceivedEvent
} from '../event_bus/event_bus.type';
import { enqueueFetchImages } from '../image/image.queue';
import { DICTIONARY_JOB_ATTEMPTS, enqueueFetchTranslations } from './add_word.queue';

interface DefinerWorkerResponse {
  definitions: Array<string | { text: string }>;
}

interface TranslatorWorkerResponse {
  translations: string[];
}

function toLanguageCode(lang: string): LanguageCode | undefined {
  return (SUPPORTED_LANGUAGES as readonly string[]).includes(lang)
    ? (lang as LanguageCode)
    : undefined;
}

const redisUrl = env.REDIS_URL;
export const workerConnection = new IORedis(redisUrl, { maxRetriesPerRequest: null });

const DEFINER_API_URL = env.DEFINER_API_URL;
const TRANSLATOR_API_URL = env.TRANSLATOR_API_URL;

export const dictionaryWorker = new Worker('dictionaryQueue', async (job: Job) => {
  if (job.name === 'fetchDefinitions') {
    const { userId, username, wordId, wordText } = job.data;

    const word = await prisma.word.findUnique({
      where: { id: wordId },
      include: { dictionary: true, definitions: { select: { id: true, text: true }, orderBy: { id: 'asc' } } }
    });

    if (!word?.dictionary) {
      console.error(`Word or dictionary not found for wordId ${wordId}`);
      return;
    }

    const { targetLanguage, baseLanguage } = word.dictionary;
    const createdDefinitions = word.definitions.length > 0
      // A retry after a later step failed: the definitions are already saved.
      ? word.definitions
      : await fetchAndSaveDefinitions(wordId, wordText, targetLanguage);

    if (createdDefinitions.length === 0) {
      await publishDefinitionsFailed(username, [{ wordId, word: wordText, status: 'NOT_FOUND' }]);
      return;
    }

    await invalidateDashboardCache(userId, word.dictionary.id);

    // 3. Send "definitions received" event
    const definitionsReceivedEvent: DictionaryAddDefinitionsReceivedEvent = {
      version: 'v1',
      type: 'dictionary_add_definitions_received',
      words: [
        {
          wordId: wordId,
          word: wordText,
          definitions: createdDefinitions.map(d => ({ id: d.id, text: d.text }))
        }
      ]
    };
    await publishEvent(username, definitionsReceivedEvent);

    // 4. Enqueue translation job for all definitions of this word
    await enqueueFetchTranslations(
      createdDefinitions.map(d => ({ id: d.id, text: d.text })),
      userId,
      username,
      wordId,
      wordText,
      toLanguageCode(targetLanguage),
      toLanguageCode(baseLanguage),
    );

    // 5. Enqueue image generation jobs for all definitions of this word (skipped without CARD_IMAGES)
    await enqueueFetchImages(
      userId,
      createdDefinitions.map((d) => ({
        definitionId: d.id,
        definitionText: d.text,
        username,
        wordId,
        wordText,
      }))
    );
  } else if (job.name === 'fetchTranslations' || job.name === 'fetchTranslation') {
    const { definitions, definitionId, definitionText, userId, username, wordId, sourceLanguage, targetLanguage } = job.data;

    const requested: { id: number; text: string }[] = Array.isArray(definitions)
      ? definitions
      : (definitionId && definitionText ? [{ id: definitionId, text: definitionText }] : []);

    // The learner may have deleted the word or definition since the job was queued: translating
    // it would only fail on the missing row, and every retry would fail the same way.
    const stillThere = new Set(
      (await prisma.definition.findMany({ where: { id: { in: requested.map((d) => d.id) } }, select: { id: true } })).map((d) => d.id),
    );
    const defsToTranslate = requested.filter((d) => stillThere.has(d.id));

    if (defsToTranslate.length === 0) {
      return;
    }

    let srcLang = sourceLanguage;
    let tgtLang = targetLanguage;

    if (!srcLang || !tgtLang) {
      const word = await prisma.word.findUnique({
        where: { id: wordId },
        include: { dictionary: true }
      });

      if (word?.dictionary) {
        srcLang = word.dictionary.targetLanguage;
        tgtLang = word.dictionary.baseLanguage;
      }
    }

    if (!srcLang || !tgtLang) {
      throw new Error(`Dictionary languages not found for word ${wordId}`);
    }

    const translatorRes = await fetch(TRANSLATOR_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceLanguage: srcLang,
        targetLanguage: tgtLang,
        texts: defsToTranslate.map(d => d.text),
        translatorApp: env.TRANSLATOR_APP_TYPE
      })
    });

    if (!translatorRes.ok) {
      throw new Error(`Translator API error for word ${wordId}: ${await translatorRes.text()}`);
    }

    const translatorData = (await translatorRes.json()) as TranslatorWorkerResponse;
    const translatedTexts = translatorData.translations;

    if (!Array.isArray(translatedTexts) || translatedTexts.length !== defsToTranslate.length) {
      throw new Error(`Translator API returned mismatched translations count: expected ${defsToTranslate.length}, got ${translatedTexts?.length}`);
    }

    // Save translations (batch upsert via transaction)
    await prisma.$transaction(
      defsToTranslate.map((def, i) => {
        const translatedText = translatedTexts[i];
        if (typeof translatedText !== 'string') {
          throw new Error(`Invalid translation received for definition ${def.id}`);
        }
        return prisma.definitionTranslation.upsert({
          where: { definitionId: def.id },
          update: { text: translatedText },
          create: { definitionId: def.id, text: translatedText },
        });
      })
    );

    // The dashboard lists words needing attention with their translations.
    await invalidateDashboardCache(userId);

    const savedTranslations: { id: number; translation: string }[] = defsToTranslate.map((def, i) => ({
      id: def.id,
      translation: translatedTexts[i],
    }));

    appEvents.emit(Events.TRANSLATION_ADDED, {
      username,
      wordId,
      definitions: savedTranslations
    });
  }
}, { connection: workerConnection });

/**
 * Asks the definer for the meanings of a word and saves them, marking the word READY, or
 * NOT_FOUND when the definer knows none. A definer error throws, so the job is tried again.
 */
async function fetchAndSaveDefinitions(wordId: number, wordText: string, language: string) {
  const definerRes = await fetch(DEFINER_API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      language,
      text: wordText,
      definerApp: env.DEFINER_APP_TYPE
    })
  });

  if (!definerRes.ok) {
    throw new Error(`Definer API error: ${await definerRes.text()}`);
  }

  const { definitions } = (await definerRes.json()) as DefinerWorkerResponse;

  if (definitions.length === 0) {
    await prisma.word.updateMany({ where: { id: wordId }, data: { definitionsStatus: 'NOT_FOUND' } });
    return [];
  }

  const [saved] = await prisma.$transaction([
    prisma.definition.createManyAndReturn({
      data: definitions.map((def) => ({
        text: typeof def === 'string' ? def : def.text,
        wordId,
      })),
      select: { id: true, text: true },
    }),
    prisma.word.update({ where: { id: wordId }, data: { definitionsStatus: 'READY' } }),
  ]);
  return saved;
}

async function publishDefinitionsFailed(username: string, words: DictionaryAddDefinitionsFailedEvent['words']) {
  const event: DictionaryAddDefinitionsFailedEvent = { version: 'v1', type: 'dictionary_add_definitions_failed', words };
  await publishEvent(username, event);
}

dictionaryWorker.on('failed', async (job, err) => {
  console.error(`Job ${job?.id} of type ${job?.name} failed with error ${err.message}`);
  // Out of attempts: tell the learner, who would otherwise wait for these cards forever.
  if (job?.name !== 'fetchDefinitions' || job.attemptsMade < DICTIONARY_JOB_ATTEMPTS) return;
  const { wordId, wordText, username } = job.data;
  try {
    const marked = await prisma.word.updateMany({
      where: { id: wordId, definitionsStatus: 'PENDING' },
      data: { definitionsStatus: 'FAILED' },
    });
    if (marked.count > 0) {
      await publishDefinitionsFailed(username, [{ wordId, word: wordText, status: 'FAILED' }]);
    }
  } catch (error) {
    console.error(`Could not mark the definitions of word ${wordId} as failed:`, error);
  }
});
