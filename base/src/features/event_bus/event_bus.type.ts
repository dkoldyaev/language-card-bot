import type { LanguageCode } from '../../types/language';

export type MercureVersion = 'v1';

export interface BaseMercureEvent {
  version: MercureVersion;
  type: string;
}

export interface StateSyncMercureEvent extends BaseMercureEvent {
  type: 'state_sync';
  activeDictionaryId?: number | null;
  activeDictionary?: { id: number; name: string; targetLanguage: LanguageCode; baseLanguage: LanguageCode } | null;
  currentWordId?: number | null;
  currentWord?: { id: number; text: string } | null;
  showVariants?: boolean;
  showDefinitionTranslation?: boolean;
  currentDefinitionId?: number | null;
  currentDefinition?: { id: number; text: string; translation: string | null; images?: QuizCardImageItem[] } | null;
}

export interface EchoMercureEvent extends BaseMercureEvent {
  type: 'echo';
  message: string;
  data: unknown;
  user: {
    username: string;
  };
}

export interface SettingsSyncMercureEvent extends BaseMercureEvent {
  type: 'settings_sync';
  settings: {
    baseLanguage: LanguageCode;
    targetLanguage: LanguageCode;
  };
}

export interface DictionariesSyncMercureEvent extends BaseMercureEvent {
  type: 'dictionaries_sync';
  dictionaries: {
    id: number;
    name: string;
    targetLanguage: LanguageCode;
    baseLanguage: LanguageCode;
    wordCount?: number;
    isActive?: boolean;
  }[];
  activeDictionaryId?: number | null;
}

export interface DictionaryAddDuplicateEvent extends BaseMercureEvent {
  type: 'dictionary_add_duplicate';
  words: string[];
}

export interface DictionaryAddProcessingItem {
  wordId: number;
  word: string;
  presets?: { id: number; title: string }[];
}

export interface DictionaryAddProcessingEvent extends BaseMercureEvent {
  type: 'dictionary_add_processing';
  words: DictionaryAddProcessingItem[];
}

export interface DictionaryAddDefinitionItem {
  id: number;
  text: string;
  presets?: { id: number; title: string }[];
}

export interface DictionaryAddDefinitionsWordItem {
  wordId: number;
  word: string;
  definitions: DictionaryAddDefinitionItem[];
}

export interface DictionaryAddDefinitionsReceivedEvent extends BaseMercureEvent {
  type: 'dictionary_add_definitions_received';
  words: DictionaryAddDefinitionsWordItem[];
}

export interface DictionaryAddDefinitionsFailedItem {
  wordId: number;
  word: string;
  /** NOT_FOUND: the definer knows no meaning (often a typo); FAILED: it kept failing. */
  status: 'NOT_FOUND' | 'FAILED';
}

/** The definitions of these words could not be written; the learner can fix or retry them. */
export interface DictionaryAddDefinitionsFailedEvent extends BaseMercureEvent {
  type: 'dictionary_add_definitions_failed';
  words: DictionaryAddDefinitionsFailedItem[];
}

export interface DefinitionTranslationItem {
  id: number;
  translation: string;
}

export interface DefinitionTranslateLoadedWordItem {
  wordId: number;
  definitions: DefinitionTranslationItem[];
}

export interface DefinitionTranslateLoadedEvent extends BaseMercureEvent {
  type: 'definition_translate_loaded';
  words: DefinitionTranslateLoadedWordItem[];
}

export interface QuizCardImageItem {
  id: number;
  url: string;
  source: string;
}

export interface QuizCardMercureEvent extends BaseMercureEvent {
  type: 'quiz_card';
  wordId: number;
  definition: {
    id: number;
    text: string;
    translation: string | null;
    images?: QuizCardImageItem[];
  };
}

export interface QuizVariantsMercureEvent extends BaseMercureEvent {
  type: 'quiz_variants';
  variants: string[];
}

export interface QuizDefinitionTranslationMercureEvent extends BaseMercureEvent {
  type: 'quiz_definition_translation';
  translation: string;
}

export interface QuizAnswerEvaluationMercureEvent extends BaseMercureEvent {
  type: 'quiz_answer_evaluation';
  result: 'SUCCESS' | 'CLOSE_MATCH' | 'INCORRECT';
  suggestion: string;
}

export interface QuizCleanupMercureEvent extends BaseMercureEvent {
  type: 'quiz_cleanup';
}


export interface DefinitionImagesLoadedDefinitionItem {
  id: number;
  images: { id: number; url: string; source: string }[];
}

export interface DefinitionImagesLoadedEvent extends BaseMercureEvent {
  type: 'definition_images_loaded';
  wordId?: number;
  definitions: DefinitionImagesLoadedDefinitionItem[];
}

export type MercureEvent = 
  | DefinitionImagesLoadedEvent
  | StateSyncMercureEvent 
  | EchoMercureEvent 
  | SettingsSyncMercureEvent
  | DictionariesSyncMercureEvent
  | DictionaryAddDuplicateEvent
  | DictionaryAddProcessingEvent
  | DictionaryAddDefinitionsReceivedEvent
  | DictionaryAddDefinitionsFailedEvent
  | DefinitionTranslateLoadedEvent
  | QuizCardMercureEvent
  | QuizVariantsMercureEvent
  | QuizDefinitionTranslationMercureEvent
  | QuizAnswerEvaluationMercureEvent
  | QuizCleanupMercureEvent;
