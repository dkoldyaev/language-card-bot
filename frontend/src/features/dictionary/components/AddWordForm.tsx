import AddRoundedIcon from '@mui/icons-material/AddRounded';
import SendRoundedIcon from '@mui/icons-material/SendRounded';
import { alpha, Box, Typography } from '@mui/material';
import { useState } from 'react';
import AddWordsFeedbackAlert from '../../../shared/components/AddWordsFeedbackAlert';
import WordQuotaHint from '../../../shared/components/WordQuotaHint';
import { useActiveDictionaryId } from '../../../shared/hooks/useActiveDictionaryId';
import { parseWordLines, useAddWords } from '../../../shared/hooks/useAddWords';
import { useTranslation } from '../../../shared/i18n/I18nContext';
import { AppButton, AppCard, AppTextField, spacingTokens } from '../../../shared/ui';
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
    <AppCard
      padding="normal"
      sx={{ mb: spacingTokens.section_vertical_gap }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: spacingTokens.element_group_gap * 2 }}>
        <Box
          sx={{
            width: 40,
            height: 40,
            display: 'grid',
            placeItems: 'center',
            borderRadius: '50%',
            color: 'secondary.dark',
            backgroundColor: (th) =>
              th.palette.mode === 'dark' ? alpha(th.palette.secondary.main, 0.15) : '#FBE8E0',
            flexShrink: 0,
          }}
        >
          <AddRoundedIcon fontSize="small" />
        </Box>
        <Box>
          <Typography variant="subtitle1" sx={{ fontWeight: 800 }}>
            {targetDict ? t('dictionary.addWordsToDeck', { name: targetDict.name }) : t('dictionary.addWords')}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {targetDict ? t('dictionary.targetLangPrefix', { lang: targetDict.targetLanguage.toUpperCase() }) : ''}
            {t('dictionary.oneWordPerLine')}
          </Typography>
        </Box>
      </Box>

      <AddWordsFeedbackAlert feedback={feedback} onClose={clearFeedback} />
      <WordQuotaHint quota={quota} />

      <AppTextField
        label={t('dictionary.wordsToAddLabel')}
        multiline
        rows={4}
        fullWidth
        value={wordsText}
        onChange={(e) => setWordsText(e.target.value)}
        placeholder={t('dictionary.placeholderWords')}
        disabled={submitting}
        helperText={t('dictionary.helperText')}
        sx={{ mb: spacingTokens.element_group_gap * 2 }}
      />

      <AppButton
        variant="primary"
        disabled={!wordsText.trim() || submitting}
        loading={submitting}
        onClick={handleSubmitWords}
        endIcon={<SendRoundedIcon />}
      >
        {submitting ? t('dictionary.submittingBtn') : t('dictionary.submitWordsBtn')}
      </AppButton>
    </AppCard>
  );
}
