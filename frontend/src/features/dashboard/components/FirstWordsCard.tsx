import SendRoundedIcon from '@mui/icons-material/SendRounded';
import { Alert, Box, MenuItem, TextField, Typography } from '@mui/material';
import { useState } from 'react';
import apiClient from '../../../shared/api/client';
import AddWordsFeedbackAlert from '../../../shared/components/AddWordsFeedbackAlert';
import { parseWordLines, useAddWords } from '../../../shared/hooks/useAddWords';
import { saveBaseLanguage } from '../../../shared/i18n/helpers';
import { useTranslation } from '../../../shared/i18n/I18nContext';
import { type LanguageCode, SUPPORTED_LANGUAGES } from '../../../shared/i18n/types';
import { AppButton, AppCard, AppTextField, spacingTokens } from '../../../shared/ui';
import useStore, { type DictionaryItem } from '../../../store/useStore';

interface FirstWordsCardProps {
  dictionary: DictionaryItem;
  onWordsAdded?: () => void;
}

type LanguageField = 'targetLanguage' | 'baseLanguage';

/**
 * The empty dashboard's one step: the languages are already chosen for the user and can be
 * corrected in place, and a few words are enough to get the first cards.
 */
export default function FirstWordsCard({ dictionary, onWordsAdded }: FirstWordsCardProps) {
  const { t } = useTranslation();
  const updateDictionaryItem = useStore((state) => state.updateDictionaryItem);
  const [wordsText, setWordsText] = useState('');
  const [savingLanguage, setSavingLanguage] = useState(false);
  const [languageError, setLanguageError] = useState(false);
  const { addWords, submitting, feedback, clearFeedback } = useAddWords(dictionary.id);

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
    <TextField
      select
      size="small"
      label={label}
      value={dictionary[field]}
      disabled={savingLanguage || submitting}
      onChange={(event) => changeLanguage(field, event.target.value as LanguageCode)}
      slotProps={{ htmlInput: { 'data-testid': `first-words-${field}` } }}
      sx={{ minWidth: 160 }}
    >
      {SUPPORTED_LANGUAGES.map((code) => (
        <MenuItem key={code} value={code}>
          {t(`languages.${code}`)}
        </MenuItem>
      ))}
    </TextField>
  );

  return (
    <AppCard variant="hero" padding="spacious" data-testid="first-words-card">
      <Typography variant="overline" sx={{ color: 'primary.main', fontWeight: 800 }}>
        {t('firstWords.overline')}
      </Typography>
      <Typography variant="h4" component="h2" sx={{ color: 'text.primary', mt: 0.5, mb: 1, fontWeight: 800 }}>
        {t('firstWords.title')}
      </Typography>
      <Typography variant="body2" sx={{ color: 'text.secondary', maxWidth: 480, mb: spacingTokens.section_header_gap }}>
        {t('firstWords.desc')}
      </Typography>

      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: spacingTokens.element_group_gap * 1.5, mb: 2 }}>
        {languageSelect('targetLanguage', t('firstWords.learningLabel'))}
        {languageSelect('baseLanguage', t('firstWords.nativeLabel'))}
      </Box>

      {languageError && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setLanguageError(false)}>
          {t('firstWords.languageError')}
        </Alert>
      )}

      <AddWordsFeedbackAlert feedback={feedback} onClose={clearFeedback} />

      <AppTextField
        label={t('dictionary.wordsToAddLabel')}
        multiline
        minRows={3}
        fullWidth
        value={wordsText}
        onChange={(e) => setWordsText(e.target.value)}
        placeholder={t('dictionary.placeholderWords')}
        disabled={submitting}
        helperText={t('dictionary.helperText')}
        slotProps={{ htmlInput: { 'data-testid': 'first-words-input' } }}
        sx={{ mb: 2 }}
      />

      <AppButton
        variant="primary"
        disabled={!wordsText.trim() || submitting || savingLanguage}
        loading={submitting}
        onClick={submit}
        endIcon={<SendRoundedIcon />}
        data-testid="first-words-submit"
      >
        {t('firstWords.submit')}
      </AppButton>
    </AppCard>
  );
}
