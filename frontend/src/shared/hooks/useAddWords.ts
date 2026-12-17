import { isAxiosError } from 'axios';
import { useCallback, useEffect, useState } from 'react';
import useStore from '../../store/useStore';
import apiClient from '../api/client';
import { useTranslation } from '../i18n/I18nContext';
import { trackEvent } from '../lib/analytics';

const WORD_QUOTA_EXCEEDED = 'WORD_QUOTA_EXCEEDED';

interface AddWordBatchResponse {
  addedCount: number;
  duplicateCount: number;
  limitedCount: number;
}

export interface AddWordsFeedback {
  severity: 'success' | 'info' | 'warning' | 'error';
  message: string;
  /** The free daily word limit stopped some words: signing in lifts it. */
  suggestSignIn: boolean;
}

/** Today's free words of an anonymous learner; registered learners have no limit. */
export interface WordQuota {
  limit: number;
  remaining: number;
}

export type AddWordsOutcome =
  | { status: 'added'; addedCount: number; duplicateCount: number; limitedCount: number }
  | { status: 'quota-exceeded' }
  | { status: 'failed' };

/** Splits a text box into words: one per line, blank lines ignored. */
export const parseWordLines = (text: string): string[] =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

/**
 * Adds words to a dictionary and describes the result for the user, including the
 * anonymous daily word limit, so every place that adds words reports it the same way.
 */
export function useAddWords(dictionaryId: number | null) {
  const { t } = useTranslation();
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<AddWordsFeedback | null>(null);
  const isAnonymous = useStore((state) => state.profile?.isAnonymous === true);
  const [quota, setQuota] = useState<WordQuota | null>(null);

  // Shown before the limit is hit, so it is never a surprise.
  const refreshQuota = useCallback(async () => {
    if (!isAnonymous) {
      setQuota(null);
      return;
    }
    try {
      const response = await apiClient.get<{ quota: WordQuota | null }>('/settings/word-quota');
      setQuota(response.data.quota);
    } catch (error) {
      console.error('Failed to load the word quota:', error);
    }
  }, [isAnonymous]);

  useEffect(() => {
    refreshQuota();
  }, [refreshQuota]);

  const describe = useCallback(
    (words: string[], outcome: AddWordsOutcome): AddWordsFeedback => {
      if (outcome.status === 'failed') {
        return { severity: 'error', message: t('addWords.failed'), suggestSignIn: false };
      }
      if (outcome.status === 'quota-exceeded') {
        return { severity: 'warning', message: t('addWords.quotaExceeded'), suggestSignIn: true };
      }
      const { addedCount, duplicateCount, limitedCount } = outcome;
      if (limitedCount > 0) {
        return {
          severity: 'warning',
          message: t('addWords.partlyLimited', { added: addedCount, limited: limitedCount }),
          suggestSignIn: true,
        };
      }
      if (addedCount === 0) {
        return { severity: 'info', message: t('addWords.allDuplicates'), suggestSignIn: false };
      }
      const added =
        words.length === 1 ? t('addWords.addedOne', { word: words[0] }) : t('addWords.addedMany', { count: addedCount });
      const message = duplicateCount > 0 ? `${added} ${t('addWords.someDuplicates', { count: duplicateCount })}` : added;
      return { severity: 'success', message, suggestSignIn: false };
    },
    [t]
  );

  const addWords = useCallback(
    async (words: string[]): Promise<AddWordsOutcome> => {
      if (words.length === 0 || dictionaryId === null) return { status: 'failed' };

      setSubmitting(true);
      setFeedback(null);
      let outcome: AddWordsOutcome;
      try {
        const response = await apiClient.post<AddWordBatchResponse>('/add_word/batch', { words, dictionaryId });
        const { addedCount, duplicateCount, limitedCount } = response.data;
        outcome = { status: 'added', addedCount, duplicateCount, limitedCount };
        if (addedCount > 0) trackEvent('Word Added');
      } catch (error) {
        const quotaExceeded =
          isAxiosError<{ code?: string }>(error) &&
          error.response?.status === 429 &&
          error.response.data?.code === WORD_QUOTA_EXCEEDED;
        if (!quotaExceeded) console.error('Failed to add words:', error);
        outcome = quotaExceeded ? { status: 'quota-exceeded' } : { status: 'failed' };
      } finally {
        setSubmitting(false);
      }
      setFeedback(describe(words, outcome));
      refreshQuota();
      return outcome;
    },
    [describe, dictionaryId, refreshQuota]
  );

  const clearFeedback = useCallback(() => setFeedback(null), []);

  return { addWords, submitting, feedback, clearFeedback, quota };
}
