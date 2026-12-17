import AddRoundedIcon from '@mui/icons-material/AddRounded';
import SendRoundedIcon from '@mui/icons-material/SendRounded';
import { alpha, Box, Typography } from '@mui/material';
import type React from 'react';
import { useState } from 'react';
import AddWordsFeedbackAlert from '../../../shared/components/AddWordsFeedbackAlert';
import WordQuotaHint from '../../../shared/components/WordQuotaHint';
import { useActiveDictionaryId } from '../../../shared/hooks/useActiveDictionaryId';
import { useAddWords } from '../../../shared/hooks/useAddWords';
import { useTranslation } from '../../../shared/i18n/I18nContext';
import { AppButton, AppCard, AppTextField, spacingTokens } from '../../../shared/ui';
import useStore from '../../../store/useStore';

interface QuickAddWordCardProps {
  onWordAdded?: (word: string) => void;
}

export default function QuickAddWordCard({ onWordAdded }: QuickAddWordCardProps) {
  const { t } = useTranslation();
  const [wordText, setWordText] = useState('');
  const targetDictId = useActiveDictionaryId();
  const targetDict = useStore((state) => state.dictionaries.find((d) => d.id === targetDictId));
  const { addWords, submitting, feedback, clearFeedback, quota } = useAddWords(targetDictId);

  const handleAdd = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanWord = wordText.trim();
    if (!cleanWord || submitting || !targetDictId) return;

    const outcome = await addWords([cleanWord]);
    if (outcome.status === 'added') {
      setWordText('');
      if (outcome.addedCount > 0) onWordAdded?.(cleanWord);
    }
  };

  return (
    <AppCard padding="compact">
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, mb: spacingTokens.element_group_gap * 1.5 }}>
        <Box
          sx={{
            width: 34,
            height: 34,
            display: 'grid',
            placeItems: 'center',
            borderRadius: '50%',
            color: 'secondary.main',
            backgroundColor: alpha('#E8A17F', 0.15),
            flexShrink: 0,
          }}
        >
          <AddRoundedIcon fontSize="small" />
        </Box>
        <Box>
          <Typography variant="subtitle2" component="h3" sx={{ fontWeight: 800 }}>
            {t('dashboard.quickAddTitle')}
          </Typography>
          {targetDict && (
            <Typography variant="caption" color="text.secondary">
              {/* A generated name such as "ES (EN)" already names the language. */}
              {targetDict.name.toUpperCase().includes(targetDict.targetLanguage.toUpperCase())
                ? targetDict.name
                : `${targetDict.name} (${targetDict.targetLanguage.toUpperCase()})`}
            </Typography>
          )}
        </Box>
      </Box>

      <AddWordsFeedbackAlert feedback={feedback} onClose={clearFeedback} />
      <WordQuotaHint quota={quota} />

      <Box component="form" onSubmit={handleAdd} sx={{ display: 'flex', gap: spacingTokens.element_group_gap, alignItems: 'stretch' }}>
        <AppTextField
          size="small"
          fullWidth
          placeholder={t('dashboard.quickAddPlaceholder')}
          value={wordText}
          onChange={(e) => setWordText(e.target.value)}
          disabled={submitting}
          sx={{height: '100%'}}
        />
        <AppButton
          type="submit"
          variant="primary"
          size="small"
          disabled={!wordText.trim() || submitting}
          loading={submitting}
          endIcon={<SendRoundedIcon fontSize="small" />}
          sx={{ whiteSpace: 'nowrap', px: 2 }}
        >
          {t('dashboard.quickAddBtn')}
        </AppButton>
      </Box>
    </AppCard>
  );
}
