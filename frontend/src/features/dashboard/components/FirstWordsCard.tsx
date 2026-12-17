import SendRoundedIcon from '@mui/icons-material/SendRounded';
import { useMemo, useState } from 'react';
import apiClient from '../../../shared/api/client';
import AddWordsFeedbackAlert from '../../../shared/components/AddWordsFeedbackAlert';
import WordQuotaHint from '../../../shared/components/WordQuotaHint';
import { parseWordLines, useAddWords } from '../../../shared/hooks/useAddWords';
import { saveBaseLanguage } from '../../../shared/i18n/helpers';
import { useTranslation } from '../../../shared/i18n/I18nContext';
import { type LanguageCode, SUPPORTED_LANGUAGES } from '../../../shared/i18n/types';
import { AppButton, AppCard, AppSelect, AppTextField, Heading, Notice, Stack, Text } from '../../../shared/ui';
import useStore, { type DictionaryItem } from '../../../store/useStore';
import StarterPresets from './StarterPresets';

/** Ready sets offered on the first screen; more are on the dictionary page. */
const STARTER_PRESETS_SHOWN = 4;

interface FirstWordsCardProps {
  dictionary: DictionaryItem;
  onWordsAdded?: () => void;
}

type LanguageField = 'targetLanguage' | 'baseLanguage';

/**
 * The empty dashboard's one step. It asks which language the visitor learns (a guess is already
 * filled in), offers ready sets of words for it, and takes the visitor's own words otherwise.
 */
export default function FirstWordsCard({ dictionary, onWordsAdded }: FirstWordsCardProps) {
  const { t } = useTranslation();
  const updateDictionaryItem = useStore((state) => state.updateDictionaryItem);
  const [wordsText, setWordsText] = useState('');
  const [savingLanguage, setSavingLanguage] = useState(false);
  const [languageError, setLanguageError] = useState(false);
  const { addWords, submitting, feedback, clearFeedback, quota } = useAddWords(dictionary.id);
  const allPresets = useStore((state) => state.presets);
  const starterPresets = useMemo(
    () =>
      allPresets
        // An empty pack gives a beginner nothing to learn.
        .filter((preset) => preset.body.length > 0 && (preset.for_language || preset.forLanguage)?.toLowerCase() === dictionary.targetLanguage)
        .slice(0, STARTER_PRESETS_SHOWN),
    [allPresets, dictionary.targetLanguage]
  );

  const changeLanguage = async (field: LanguageField, language: LanguageCode) => {
    if (dictionary[field] === language) return;
    const other = field === 'targetLanguage' ? dictionary.baseLanguage : dictionary.targetLanguage;
    // Picking the other side's language swaps the pair instead of making it invalid.
    const update =
      language === other
        ? { targetLanguage: dictionary.baseLanguage, baseLanguage: dictionary.targetLanguage }
        : { [field]: language };

    setSavingLanguage(true);
    setLanguageError(false);
    try {
      const response = await apiClient.patch<{ dictionary: DictionaryItem }>(`/dictionaries/${dictionary.id}`, update);
      updateDictionaryItem(dictionary.id, response.data.dictionary);
      if ('baseLanguage' in update && update.baseLanguage) saveBaseLanguage(update.baseLanguage as LanguageCode);
    } catch (error) {
      console.error('Failed to change dictionary languages:', error);
      setLanguageError(true);
    } finally {
      setSavingLanguage(false);
    }
  };

  const submit = async () => {
    const words = parseWordLines(wordsText);
    if (words.length === 0) return;
    const outcome = await addWords(words);
    if (outcome.status === 'added') {
      setWordsText('');
      if (outcome.addedCount > 0) onWordsAdded?.();
    }
  };

  const languageSelect = (field: LanguageField, label: string) => (
    <AppSelect
      label={label}
      value={dictionary[field]}
      disabled={savingLanguage || submitting}
      onChange={(language) => changeLanguage(field, language)}
      inputTestId={`first-words-${field}`}
      options={SUPPORTED_LANGUAGES.map((code) => ({ value: code, label: t(`languages.${code}`) }))}
    />
  );

  return (
    <AppCard variant="hero" padding="spacious" data-testid="first-words-card">
      <Stack gap="lg">
        <Stack gap="md">
          <Stack gap="xxs">
            <Text variant="eyebrow">{t('firstWords.overline')}</Text>
            <Heading size="hero" as="h2">
              {t('firstWords.languageQuestion')}
            </Heading>
          </Stack>
          <Stack direction={{ xs: 'column', sm: 'row' }} gap="sm">
            {languageSelect('targetLanguage', t('firstWords.learningLabel'))}
            {languageSelect('baseLanguage', t('firstWords.nativeLabel'))}
          </Stack>
          {languageError && (
            <Notice tone="error" onClose={() => setLanguageError(false)}>
              {t('firstWords.languageError')}
            </Notice>
          )}
        </Stack>

        {starterPresets.length > 0 && (
          <Stack gap="sm">
            <Stack gap="xxs">
              <Heading size="card" as="h3">
                {t('firstWords.presetsTitle')}
              </Heading>
              <Text variant="small" tone="muted">
                {t('firstWords.presetsDesc')}
              </Text>
            </Stack>
            <StarterPresets dictionary={dictionary} presets={starterPresets} onApplied={() => onWordsAdded?.()} />
          </Stack>
        )}

        <Stack gap="sm" align="start">
          <Stack gap="xxs">
            <Heading size="card" as="h3">
              {starterPresets.length > 0 ? t('firstWords.ownWordsTitleAlternative') : t('firstWords.ownWordsTitle')}
            </Heading>
            <Text variant="small" tone="muted" measure>
              {t('firstWords.desc')}
            </Text>
          </Stack>
          <AddWordsFeedbackAlert feedback={feedback} onClose={clearFeedback} />
          <AppTextField
            label={t('dictionary.wordsToAddLabel')}
            multiline
            minRows={3}
            value={wordsText}
            onChange={(e) => setWordsText(e.target.value)}
            placeholder={t('dictionary.placeholderWords')}
            disabled={submitting}
            helperText={t('dictionary.helperText')}
            slotProps={{ htmlInput: { 'data-testid': 'first-words-input' } }}
          />
          <WordQuotaHint quota={quota} />
          <AppButton
            disabled={!wordsText.trim() || submitting || savingLanguage}
            loading={submitting}
            onClick={submit}
            endIcon={<SendRoundedIcon />}
            fullWidthOnMobile
            data-testid="first-words-submit"
          >
            {t('firstWords.submit')}
          </AppButton>
        </Stack>
      </Stack>
    </AppCard>
  );
}
