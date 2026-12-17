import AddRoundedIcon from '@mui/icons-material/AddRounded';
import SendRoundedIcon from '@mui/icons-material/SendRounded';
import { useState } from 'react';
import AddWordsFeedbackAlert from '../../../shared/components/AddWordsFeedbackAlert';
import WordQuotaHint from '../../../shared/components/WordQuotaHint';
import { useActiveDictionaryId } from '../../../shared/hooks/useActiveDictionaryId';
import { parseWordLines, useAddWords } from '../../../shared/hooks/useAddWords';
import { useTranslation } from '../../../shared/i18n/I18nContext';
import { AppButton, AppCard, AppTextField, CardHeader, IconBadge, Stack } from '../../../shared/ui';
import useStore from '../../../store/useStore';

interface AddWordFormProps {
  dictionaryId?: number;
}

export default function AddWordForm({ dictionaryId }: AddWordFormProps = {}) {
  const { t } = useTranslation();
  const [wordsText, setWordsText] = useState('');
  const activeDictionaryId = useActiveDictionaryId();
  const targetDictId = dictionaryId ?? activeDictionaryId;
  const targetDict = useStore((state) => state.dictionaries.find((d) => d.id === targetDictId));
  const { addWords, submitting, feedback, clearFeedback, quota } = useAddWords(targetDictId);

  const handleSubmitWords = async () => {
    const words = parseWordLines(wordsText);
    if (words.length === 0) return;
    const outcome = await addWords(words);
    if (outcome.status === 'added') setWordsText('');
  };

  return (
    <AppCard padding="normal">
      <CardHeader
        icon={<IconBadge icon={<AddRoundedIcon />} tone="secondary" />}
        title={targetDict ? t('dictionary.addWordsToDeck', { name: targetDict.name }) : t('dictionary.addWords')}
        subtitle={`${targetDict ? t('dictionary.targetLangPrefix', { lang: targetDict.targetLanguage.toUpperCase() }) : ''}${t('dictionary.oneWordPerLine')}`}
      />
      <Stack gap="md" align="start">
        <AddWordsFeedbackAlert feedback={feedback} onClose={clearFeedback} />
        <WordQuotaHint quota={quota} />
        <AppTextField
          label={t('dictionary.wordsToAddLabel')}
          multiline
          rows={4}
          value={wordsText}
          onChange={(e) => setWordsText(e.target.value)}
          placeholder={t('dictionary.placeholderWords')}
          disabled={submitting}
          helperText={t('dictionary.helperText')}
        />
        <AppButton
          disabled={!wordsText.trim() || submitting}
          loading={submitting}
          onClick={handleSubmitWords}
          endIcon={<SendRoundedIcon />}
          fullWidthOnMobile
        >
          {submitting ? t('dictionary.submittingBtn') : t('dictionary.submitWordsBtn')}
        </AppButton>
      </Stack>
    </AppCard>
  );
}
