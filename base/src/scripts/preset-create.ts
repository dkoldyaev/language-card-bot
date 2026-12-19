import 'dotenv/config';
import { redisClient } from '../core/cache';
import { enqueueGeneratePreset, presetQueueConnection } from '../features/preset/preset.queue';
import {
  DEFINER_APPS,
  type DefinerApp,
  type DefinitionsCount,
  type LlmSpec,
  type PresetDto,
  type PresetGenerationOverrides,
  parseLlmSpec,
  TRANSLATOR_APPS,
  type TranslatorApp,
} from '../features/preset/preset.type';
import { createAndEnqueuePresetBatchTask } from '../features/preset/preset_batch_task.service';
import {
  describePresetServices,
  flexWarnings,
  generatePreset,
  resolvePresetServices,
} from '../features/preset/preset_generator.service';
import { prisma } from '../prisma';
import { type LanguageCode, LanguageCodeSchema } from '../types/language';

interface CliParams {
  languages: LanguageCode[];
  presetId?: number;
  wordCounts: number[];
  levels: string[];
  themes: string[];
  translationLanguages?: string[];
  title?: string;
  description?: string;
  asyncMode: boolean;
  singleRequest: boolean;
  services: PresetGenerationOverrides;
  definitions: DefinitionsCount | undefined;
  flex: boolean;
  batch: boolean;
  images: boolean;
}

function printUsage() {
  console.log(`
Usage:
  npm run preset:create -- --language <codeOrName> [options]

Required:
  --language, -l <lang>         Language code(s) (e.g. en, es, fr, de, ru).
                                Can be specified multiple times (--language en --language fr)
                                or comma-separated (--language en,fr).

Optional:
  --level <levels>              CEFR level(s) (e.g. A0, A1, A2, B1, B2, C1, C2).
                                Can be specified multiple times (--level B1 --level B2)
                                or comma-separated (--level B1,B2).
  --theme, --topic, -t          Theme(s) for words (e.g. travel, food, IT).
                                Can be specified multiple times (--theme travel --theme IT)
                                or comma-separated (--theme travel,IT).
  --word-count,                 Target number of words per preset (default: 100).
  --words-count, -w             Pass comma-separated values (e.g. 10,10,10) to create
                                multiple presets without repeating words.
  --translationLanguage,        Target language(s) for definition translations.
  --translation-language, -tl   Can be specified multiple times or comma-separated (e.g. ru,es).
                                Default: all available languages (except source language).
  --preset-id <id>              Add new words to an existing preset instead of creating one
                                (single language and word count only). All words already in the
                                preset are sent to the LLM as excluded words; any it still returns
                                are discarded. --title and --description are ignored.
  --title <title>               Preset title (default auto-generated).
  --description <desc>          Preset description.
  --async                       Enqueue preset creation jobs to BullMQ queue instead of synchronous generation.

Generation mode:
  --single-request              Ask the LLM for the whole dictionary (words, masked definitions and
                                translations) in one request per batch, instead of the pipeline
                                words -> Definer -> filtering -> Translator. Batches are sized to fit
                                the model's output token limit; needs --definitions-count or
                                --definitions-max-count to size them.

Definitions per word (minimum is asked for in the prompt; words with >= 1 valid definition are kept):
  --definitions-count <n>       Target n definitions per word (caps at most n in schema).
  --definitions-min-count <n>   Ask in prompt for at least n definitions per word.
  --definitions-max-count <n>   At most n definitions per word (enforced in schema and trimmed).
                                --definitions-count cannot be combined with min/max.

Cost:
  --no-flex                     Call Gemini at the standard tier. By default Gemini stages use
                                Flex inference: half price, but each request may take minutes; the
                                Definer and Translator are asked to use Flex too.
                                Mistral has no Flex: its stages run at the standard tier (warned).
  --batch                       Send every LLM request through the provider's Batch API (Gemini or
                                Mistral; half price, each job may take up to ~24 h). Flex does not apply.
                                Pipeline: runs here and waits for the jobs (or in the worker with --async);
                                the words and filter stages, the Definer and the Translator all ask their
                                LLMs in batch mode (the Definer and Translator need LLM_BATCHES_URL and
                                LLM_BATCH_POLL_INTERVAL_MS in their env).
                                With --single-request: runs via a persistent PostgreSQL
                                PresetGenerationTask draft and chained BullMQ jobs (submitPresetBatch ->
                                delayed pollPresetBatch); always asynchronous, nothing is held in memory.
                                Required when the dictionary does not fit into one response
                                (words × definitions × languages).

Pictures:
  --no-images                   Do not search pictures for the definitions. By default every new
                                definition gets pictures the way learners' cards do (LLM_PROVIDER/
                                LLM_MODEL write and review the searches, IMAGE_*_PROVIDER finds the
                                photos) and their ids are kept in the preset, so learners who add
                                it get them without a search of their own. Fill in a preset made
                                without them with npm run preset:images.

LLMs and services (an LLM is given as <provider>:<model>, provider: mistral | gemini | mock):
  --llm <provider:model>        LLM for every stage below that is not set explicitly.
  --words-llm <provider:model>  Pipeline: generates the word list.
  --filter-llm <provider:model> Pipeline: filters definitions by level and masks the target word.
  --definer-app <app>           Pipeline: Definer app (${DEFINER_APPS.join(', ')}).
  --definer-llm <provider:model>
                                Pipeline: LLM the Definer service uses (LLM-based definer apps
                                and CEFR level tagging in freedictionary).
  --translator-app <app>        Translator app (${TRANSLATOR_APPS.join(', ')}).
  --translator-llm <provider:model>
                                LLM the Translator service uses (LLM-based translator apps).
  --dictionary-llm <provider:model>
                                Single request: generates the whole dictionary.
  Not set: LLM_PROVIDER/LLM_MODEL, DEFINER_APP_TYPE, TRANSLATOR_APP_TYPE from this service's env;
  the Definer and Translator use the LLM from their own env.

Examples:
  npm run preset:create -- --language en --level B1 --level B2 --theme travel --word-count 10,10,10
  npm run preset:create -- --language en --level B1 --translationLanguage ru --word-count 20
  npm run preset:create -- --language en --language fr --level B2 --word-count 50
  npm run preset:create -- --language es --preset-id 1 --words-count 20
  npm run preset:create -- --language en --level A2 --words-llm gemini:gemini-2.5-flash \
    --filter-llm mistral:mistral-small-2603 --translator-app llm --translator-llm gemini:gemini-2.5-pro
  npm run preset:create -- --language en --level B1 --translation-language ru,es \
    --single-request --dictionary-llm gemini:gemini-2.5-pro --word-count 30
`);
}

function parseCliArgs(): CliParams {
  const args = process.argv.slice(2);
  const rawLanguages: LanguageCode[] = [];
  let presetId: number | undefined;
  const rawWordCounts: number[] = [];
  const rawLevels: string[] = [];
  const rawThemes: string[] = [];
  const rawTranslationLanguages: string[] = [];
  let title: string | undefined;
  let description: string | undefined;
  let asyncMode = false;
  let singleRequest = false;
  let flex = true;
  let batch = false;
  let images = true;
  let definitionsCount: number | undefined;
  let definitionsMin: number | undefined;
  let definitionsMax: number | undefined;

  const parsePositiveInt = (option: string, value: string | undefined): number => {
    if (!value || !/^\d+$/.test(value) || Number(value) < 1) {
      throw new Error(`${option} must be a positive integer (got "${value}").`);
    }
    return Number(value);
  };
  const services: PresetGenerationOverrides = {};

  const llmOptions: Record<string, keyof PresetGenerationOverrides> = {
    '--llm': 'llm',
    '--words-llm': 'wordsLlm',
    '--filter-llm': 'filterLlm',
    '--definer-llm': 'definerLlm',
    '--translator-llm': 'translatorLlm',
    '--dictionary-llm': 'dictionaryLlm',
  };

  const setLlm = (option: string, value: string | undefined) => {
    if (!value) throw new Error(`${option} requires a value: <provider>:<model>.`);
    const key = llmOptions[option] as 'llm' | 'wordsLlm' | 'filterLlm' | 'definerLlm' | 'translatorLlm' | 'dictionaryLlm';
    const spec: LlmSpec = parseLlmSpec(value);
    services[key] = spec;
  };

  const setDefinerApp = (value: string | undefined) => {
    if (!value || !(DEFINER_APPS as readonly string[]).includes(value)) {
      throw new Error(`--definer-app must be one of: ${DEFINER_APPS.join(', ')} (got "${value}").`);
    }
    services.definerApp = value as DefinerApp;
  };

  const setTranslatorApp = (value: string | undefined) => {
    if (!value || !(TRANSLATOR_APPS as readonly string[]).includes(value)) {
      throw new Error(`--translator-app must be one of: ${TRANSLATOR_APPS.join(', ')} (got "${value}").`);
    }
    services.translatorApp = value as TranslatorApp;
  };

  const addLanguages = (val: string) => {
    val.split(',').forEach((s) => {
      const trimmed = s.trim().toLowerCase();
      if (trimmed) rawLanguages.push(LanguageCodeSchema.parse(trimmed));
    });
  };

  const addLevels = (val: string) => {
    val.split(',').forEach((s) => {
      const trimmed = s.trim().toUpperCase();
      if (trimmed) rawLevels.push(trimmed);
    });
  };

  const addThemes = (val: string) => {
    val.split(',').forEach((s) => {
      const trimmed = s.trim();
      if (trimmed) rawThemes.push(trimmed);
    });
  };

  const addWordCounts = (val: string) => {
    val.split(',').forEach((s) => {
      const parsed = parseInt(s.trim(), 10);
      if (!Number.isNaN(parsed) && parsed > 0) {
        rawWordCounts.push(parsed);
      }
    });
  };

  const addTranslationLanguages = (val: string) => {
    val.split(',').forEach((s) => {
      const trimmed = s.trim().toLowerCase();
      if (trimmed) rawTranslationLanguages.push(trimmed);
    });
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];

    if (arg === '--help' || arg === '-h') {
      printUsage();
      process.exit(0);
    } else if (arg.startsWith('--language=')) {
      addLanguages(arg.split('=')[1]);
    } else if (arg.startsWith('-l=')) {
      addLanguages(arg.split('=')[1]);
    } else if (arg === '--language' || arg === '-l') {
      const val = args[++i];
      if (val) addLanguages(val);
    } else if (arg.startsWith('--preset-id=')) {
      const val = parseInt(arg.split('=')[1], 10);
      if (!Number.isNaN(val)) presetId = val;
    } else if (arg === '--preset-id') {
      const val = parseInt(args[++i], 10);
      if (!Number.isNaN(val)) presetId = val;
    } else if (arg.startsWith('--word-count=')) {
      addWordCounts(arg.split('=')[1]);
    } else if (arg.startsWith('--words-count=')) {
      addWordCounts(arg.split('=')[1]);
    } else if (arg.startsWith('-w=')) {
      addWordCounts(arg.split('=')[1]);
    } else if (arg === '--word-count' || arg === '--words-count' || arg === '-w') {
      const val = args[++i];
      if (val) addWordCounts(val);
    } else if (arg.startsWith('--level=')) {
      addLevels(arg.split('=')[1]);
    } else if (arg === '--level') {
      const val = args[++i];
      if (val) addLevels(val);
    } else if (arg.startsWith('--theme=') || arg.startsWith('--topic=')) {
      addThemes(arg.split('=')[1]);
    } else if (arg.startsWith('-t=')) {
      addThemes(arg.split('=')[1]);
    } else if (arg === '--theme' || arg === '--topic' || arg === '-t') {
      const val = args[++i];
      if (val) addThemes(val);
    } else if (
      arg.startsWith('--translationLanguage=') ||
      arg.startsWith('--translation-language=') ||
      arg.startsWith('--translate-to=')
    ) {
      addTranslationLanguages(arg.split('=')[1]);
    } else if (arg.startsWith('-tl=')) {
      addTranslationLanguages(arg.split('=')[1]);
    } else if (
      arg === '--translationLanguage' ||
      arg === '--translation-language' ||
      arg === '--translate-to' ||
      arg === '-tl'
    ) {
      const val = args[++i];
      if (val) addTranslationLanguages(val);
    } else if (arg.startsWith('--title=')) {
      title = arg.split('=')[1];
    } else if (arg === '--title') {
      title = args[++i];
    } else if (arg.startsWith('--description=')) {
      description = arg.split('=')[1];
    } else if (arg === '--description') {
      description = args[++i];
    } else if (arg === '--async') {
      asyncMode = true;
    } else if (arg === '--single-request') {
      singleRequest = true;
    } else if (arg === '--no-flex') {
      flex = false;
    } else if (arg === '--batch') {
      batch = true;
    } else if (arg === '--no-images') {
      images = false;
    } else if (/^--definitions-(min-|max-)?count(=|$)/.test(arg)) {
      const eqIdx = arg.indexOf('=');
      const option = eqIdx >= 0 ? arg.slice(0, eqIdx) : arg;
      const value = parsePositiveInt(option, eqIdx >= 0 ? arg.slice(eqIdx + 1) : args[++i]);
      if (option === '--definitions-count') definitionsCount = value;
      else if (option === '--definitions-min-count') definitionsMin = value;
      else definitionsMax = value;
    } else if (arg.split('=')[0] in llmOptions) {
      const eqIdx = arg.indexOf('=');
      if (eqIdx >= 0) setLlm(arg.slice(0, eqIdx), arg.slice(eqIdx + 1));
      else setLlm(arg, args[++i]);
    } else if (arg.startsWith('--definer-app=')) {
      setDefinerApp(arg.split('=')[1]);
    } else if (arg === '--definer-app') {
      setDefinerApp(args[++i]);
    } else if (arg.startsWith('--translator-app=')) {
      setTranslatorApp(arg.split('=')[1]);
    } else if (arg === '--translator-app') {
      setTranslatorApp(args[++i]);
    } else {
      throw new Error(`Unknown option: ${arg}. Run with --help to see the available options.`);
    }
  }

  let definitions: DefinitionsCount | undefined;
  if (definitionsCount !== undefined) {
    if (definitionsMin !== undefined || definitionsMax !== undefined) {
      throw new Error('--definitions-count cannot be combined with --definitions-min-count or --definitions-max-count.');
    }
    definitions = { min: definitionsCount, max: definitionsCount };
  } else if (definitionsMin !== undefined || definitionsMax !== undefined) {
    if (definitionsMin !== undefined && definitionsMax !== undefined && definitionsMin > definitionsMax) {
      throw new Error(`--definitions-min-count (${definitionsMin}) is greater than --definitions-max-count (${definitionsMax}).`);
    }
    definitions = { min: definitionsMin, max: definitionsMax };
  }
  if (singleRequest && definitions?.max === undefined) {
    throw new Error('--single-request needs --definitions-count or --definitions-max-count to size its LLM requests.');
  }

  // Refuse options the chosen mode would silently ignore
  const unused = singleRequest
    ? (['wordsLlm', 'filterLlm', 'definerApp', 'definerLlm'] as const)
    : (['dictionaryLlm'] as const);
  const unusedSet = unused.filter((key) => services[key] !== undefined);
  if (unusedSet.length > 0) {
    const flag = (key: string) => `--${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
    throw new Error(
      `${unusedSet.map(flag).join(', ')} ${unusedSet.length > 1 ? 'are' : 'is'} not used ${
        singleRequest ? 'with --single-request' : 'without --single-request'
      }.`
    );
  }

  const languages = Array.from(new Set(rawLanguages));
  const levels = Array.from(new Set(rawLevels));
  const themes = Array.from(new Set(rawThemes));
  const wordCounts = rawWordCounts.length > 0 ? rawWordCounts : [100];
  const translationLanguages =
    rawTranslationLanguages.length > 0 ? Array.from(new Set(rawTranslationLanguages)) : undefined;

  return {
    languages,
    presetId,
    wordCounts,
    levels,
    themes,
    translationLanguages,
    title,
    description,
    asyncMode,
    singleRequest,
    services,
    definitions,
    flex,
    batch,
    images,
  };
}

interface Combination {
  language: LanguageCode;
  level?: string;
  theme?: string;
}

async function main() {
  let params: CliParams;
  try {
    params = parseCliArgs();
  } catch (error: unknown) {
    console.error(`Error: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }

  if (params.languages.length === 0) {
    console.error('Error: --language is required.');
    printUsage();
    process.exit(1);
  }

  if (params.presetId !== undefined) {
    if (params.languages.length > 1) {
      console.error('Error: --preset-id cannot be used with multiple languages.');
      process.exit(1);
    }
    if (params.wordCounts.length > 1) {
      console.error('Error: --preset-id cannot be used with multiple word counts.');
      process.exit(1);
    }
  }

  // Generate Cartesian product: languages x levels x themes
  const effectiveLevels: (string | undefined)[] = params.levels.length > 0 ? params.levels : [undefined];
  const effectiveThemes: (string | undefined)[] = params.themes.length > 0 ? params.themes : [undefined];

  const combinations: Combination[] = [];
  for (const language of params.languages) {
    for (const level of effectiveLevels) {
      for (const theme of effectiveThemes) {
        combinations.push({ language, level, theme });
      }
    }
  }

  const totalRuns = combinations.length * params.wordCounts.length;
  // Single-request batch generation always runs as a persistent task; pipeline batch runs here unless --async
  const isBatchTask = params.batch && params.singleRequest;
  const isQueuedRun = params.asyncMode || isBatchTask;
  console.log(`\n============================================================`);
  console.log(`Preset Creation Plan (${isQueuedRun ? 'ASYNC / QUEUED' : 'SYNC'}):`);
  console.log(
    `- Mode:         ${
      isBatchTask
        ? 'Asynchronous Batch Chain (Postgres PresetGenerationTask + BullMQ submit/poll jobs)'
        : params.asyncMode
          ? `Asynchronous (BullMQ queue jobs)${params.batch ? ', LLM batch jobs' : ''}`
          : `Synchronous${params.batch ? ' (waits for LLM batch jobs)' : ''}`
    }`
  );
  console.log(`- Languages:    ${params.languages.join(', ')}`);
  console.log(`- Levels:       ${params.levels.length > 0 ? params.levels.join(', ') : 'any'}`);
  console.log(`- Themes:       ${params.themes.length > 0 ? params.themes.join(', ') : 'none'}`);
  console.log(`- Word counts:  ${params.wordCounts.join(', ')} (${params.wordCounts.length} preset(s) per combination)`);
  console.log(`- Translations: ${params.translationLanguages ? params.translationLanguages.join(', ') : 'all available languages'}`);
  console.log(`- Generation:   ${params.singleRequest ? 'single LLM request per batch' : 'pipeline'}`);
  console.log(`- Pictures:     ${params.images ? 'searched for every new definition and kept in the preset' : 'none (--no-images)'}`);
  const effectiveFlex = params.flex && !params.batch;
  const resolvedServices = resolvePresetServices(params.services, effectiveFlex, params.batch);
  for (const line of describePresetServices(resolvedServices, params.singleRequest, params.batch)) {
    console.log(`    ${line}`);
  }
  for (const warning of flexWarnings(resolvedServices, params.singleRequest, effectiveFlex)) {
    console.warn(`⚠️  ${warning}`);
  }
  console.log(`- Combinations: ${combinations.length}`);
  console.log(`- Total tasks:  ${totalRuns}`);
  console.log(`============================================================\n`);

  if (isQueuedRun) {
    try {
      let queuedCount = 0;
      for (const combo of combinations) {
        const { language, level, theme } = combo;
        for (let partIdx = 0; partIdx < params.wordCounts.length; partIdx++) {
          queuedCount++;
          const wordsCount = params.wordCounts[partIdx];
          const partNumber = partIdx + 1;
          const totalParts = params.wordCounts.length;

          let presetTitle: string | undefined;
          if (params.title) {
            if (totalParts > 1 && combinations.length > 1) {
              presetTitle = `${params.title} (${language.toUpperCase()}${level ? ` ${level}` : ''}) #${partNumber}`;
            } else if (totalParts > 1) {
              presetTitle = `${params.title} #${partNumber}`;
            } else if (combinations.length > 1) {
              presetTitle = `${params.title} (${language.toUpperCase()}${level ? ` ${level}` : ''})`;
            } else {
              presetTitle = params.title;
            }
          } else if (totalParts > 1) {
            const themePart = theme ? ` - ${theme}` : '';
            const levelPart = level ? ` (${level})` : '';
            presetTitle = `Preset ${language.toUpperCase()}${themePart}${levelPart} #${partNumber} - ${wordsCount} words`;
          }

          const jobInput = {
            language,
            presetId: params.presetId,
            wordsCount,
            levels: level ? [level] : undefined,
            theme,
            title: presetTitle,
            description: params.description,
            translationLanguages: params.translationLanguages,
            singleRequest: params.singleRequest,
            services: params.services,
            definitions: params.definitions,
            flex: params.flex,
            batch: params.batch,
            images: params.images,
          };

          if (isBatchTask) {
            const task = await createAndEnqueuePresetBatchTask(jobInput, (msg) => console.log(`  ${msg}`));
            console.log(
              `[Queued ${queuedCount}/${totalRuns}] PresetGenerationTask #${task.id} for language: "${language}"` +
                `${level ? `, level: "${level}"` : ''}` +
                `${theme ? `, theme: "${theme}"` : ''}` +
                ` (target: ${wordsCount} words)`
            );
          } else {
            const job = await enqueueGeneratePreset(jobInput);
            console.log(
              `[Queued ${queuedCount}/${totalRuns}] Job #${job.id} for language: "${language}"` +
                `${level ? `, level: "${level}"` : ''}` +
                `${theme ? `, theme: "${theme}"` : ''}` +
                ` (target: ${wordsCount} words)`
            );
          }
        }
      }

      console.log(`\n============================================================`);
      if (isBatchTask) {
        console.log(`✅ Successfully created ${queuedCount} persistent PresetGenerationTask(s) in PostgreSQL and enqueued batch jobs in BullMQ!`);
        console.log(`The app container worker will submit provider batches and poll them via delayed BullMQ jobs without holding state in memory.`);
      } else {
        console.log(`✅ Successfully enqueued ${queuedCount} preset generation job(s) in BullMQ!`);
        console.log(`The app container worker will process each job asynchronously with automatic exponential retries.`);
      }
      console.log(`============================================================`);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error('\nFailed to enqueue preset jobs:', msg);
      process.exit(1);
    } finally {
      await prisma.$disconnect();
      await redisClient.quit();
      await presetQueueConnection.quit();
      process.exit(0);
    }
  }

  const usedWordsByLanguage = new Map<string, Set<string>>();
  const createdPresets: PresetDto[] = [];

  try {
    let runNumber = 0;

    for (let comboIdx = 0; comboIdx < combinations.length; comboIdx++) {
      const combo = combinations[comboIdx];
      const { language, level, theme } = combo;

      if (!usedWordsByLanguage.has(language)) {
        usedWordsByLanguage.set(language, new Set<string>());
      }
      const usedWords = usedWordsByLanguage.get(language);
      if (!usedWords) throw new Error(`Failed to get used words for language: ${language}`);

      for (let partIdx = 0; partIdx < params.wordCounts.length; partIdx++) {
        runNumber++;
        const wordsCount = params.wordCounts[partIdx];
        const partNumber = partIdx + 1;
        const totalParts = params.wordCounts.length;

        let presetTitle: string | undefined;
        if (params.title) {
          if (totalParts > 1 && combinations.length > 1) {
            presetTitle = `${params.title} (${language.toUpperCase()}${level ? ` ${level}` : ''}) #${partNumber}`;
          } else if (totalParts > 1) {
            presetTitle = `${params.title} #${partNumber}`;
          } else if (combinations.length > 1) {
            presetTitle = `${params.title} (${language.toUpperCase()}${level ? ` ${level}` : ''})`;
          } else {
            presetTitle = params.title;
          }
        } else if (totalParts > 1) {
          const themePart = theme ? ` - ${theme}` : '';
          const levelPart = level ? ` (${level})` : '';
          presetTitle = `Preset ${language.toUpperCase()}${themePart}${levelPart} #${partNumber} - ${wordsCount} words`;
        }

        console.log(`\n------------------------------------------------------------`);
        console.log(
          `[Task ${runNumber}/${totalRuns}] Generating preset for language: "${language}"` +
            `${level ? `, level: "${level}"` : ''}` +
            `${theme ? `, theme: "${theme}"` : ''}` +
            ` (target: ${wordsCount} words${totalParts > 1 ? `, part ${partNumber}/${totalParts}` : ''})...`
        );
        if (usedWords.size > 0) {
          console.log(`[Task ${runNumber}/${totalRuns}] Excluding ${usedWords.size} previously used words for "${language}".`);
        }
        console.log(`------------------------------------------------------------`);

        const result = await generatePreset({
          language,
          presetId: params.presetId,
          wordsCount,
          levels: level ? [level] : undefined,
          theme,
          title: presetTitle,
          description: params.description,
          excludedWords: usedWords,
          translationLanguages: params.translationLanguages,
          singleRequest: params.singleRequest,
          services: params.services,
          definitions: params.definitions,
          flex: params.flex,
          batch: params.batch,
          images: params.images,
          onProgress: (msg) => console.log(msg),
        });

        // Track collected words so subsequent presets never repeat them
        if (Array.isArray(result.body)) {
          for (const item of result.body) {
            if (item && typeof item === 'object' && typeof item.word === 'string') {
              usedWords.add(item.word.trim().toLowerCase());
            }
          }
        }

        createdPresets.push(result);
        console.log(`[Task ${runNumber}/${totalRuns}] Completed successfully: Preset #${result.id} ("${result.title}").`);
      }
    }

    console.log(`\n============================================================`);
    console.log(`All operations completed successfully! (${createdPresets.length} preset(s) processed)`);
    console.log(`============================================================`);
    console.table(
      createdPresets.map((p) => {
        const words = Array.isArray(p.body) ? p.body.length : 0;
        return {
          ID: p.id,
          Title: p.title,
          Language: p.forLanguage,
          Words: words,
          Type: p.type,
          Description: p.description || '-',
        };
      })
    );
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    console.error('\nPreset operation failed:', msg);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
    await redisClient.quit();
    await presetQueueConnection.quit();
    process.exit(0);
  }
}

main();
