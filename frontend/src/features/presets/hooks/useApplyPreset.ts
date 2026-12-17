import { isAxiosError } from 'axios';
import { useCallback, useState } from 'react';
import apiClient from '../../../shared/api/client';
import { useTranslation } from '../../../shared/i18n';
import type { DictionaryItem } from '../../../store/useStore';
import type { PresetItem } from '../types';

/** Adds a preset's words to a dictionary and describes the outcome for the learner. */
export function useApplyPreset(dictionary: DictionaryItem | undefined, onApplied?: (preset: PresetItem) => void) {
  const { t } = useTranslation();
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [applyingId, setApplyingId] = useState<number | null>(null);

  const apply = useCallback(
    async (preset: PresetItem) => {
      if (!dictionary) return;

      setApplyingId(preset.id);
      setError(null);
      setSuccessMessage(null);

      try {
        const res = await apiClient.post('/preset/apply_preset', {
          presetId: preset.id,
          dictionaryId: dictionary.id,
        });
        setSuccessMessage(
          t('presets.addedSuccess', {
            title: preset.title,
            name: dictionary.name,
            words: res.data.wordsCount,
            defs: res.data.definitionsCount,
          })
        );
        onApplied?.(preset);
      } catch (err: unknown) {
        console.error('Failed to apply preset:', err);
        const message = isAxiosError<{ error?: string }>(err) ? err.response?.data?.error : undefined;
        setError(message || t('presets.failedApply'));
      } finally {
        setApplyingId(null);
      }
    },
    [dictionary, onApplied, t]
  );

  return { apply, applyingId, error, setError, successMessage, setSuccessMessage };
}
