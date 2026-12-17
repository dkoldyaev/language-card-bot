import AddRoundedIcon from '@mui/icons-material/AddRounded';
import { useState } from 'react';
import AddWordsFeedbackAlert from '../../../shared/components/AddWordsFeedbackAlert';
import WordQuotaHint from '../../../shared/components/WordQuotaHint';
import { useActiveDictionaryId } from '../../../shared/hooks/useActiveDictionaryId';
import { useAddWords } from '../../../shared/hooks/useAddWords';
import { useTranslation } from '../../../shared/i18n/I18nContext';
import { AppButton, AppCard, AppTextField, CardHeader, FieldWithAction, Form, IconBadge, Stack } from '../../../shared/ui';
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

  const handleAdd = async () => {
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
      <CardHeader
        icon={<IconBadge icon={<AddRoundedIcon />} tone="secondary" />}
        title={t('dashboard.quickAddTitle')}
        subtitle={
          targetDict &&
          // A generated name such as "ES (EN)" already names the language.
          (targetDict.name.toUpperCase().includes(targetDict.targetLanguage.toUpperCase())
            ? targetDict.name
            : `${targetDict.name} (${targetDict.targetLanguage.toUpperCase()})`)
        }
      />
      <Stack gap="sm">
        <AddWordsFeedbackAlert feedback={feedback} onClose={clearFeedback} />
        <WordQuotaHint quota={quota} />
        <Form onSubmit={handleAdd}>
          <FieldWithAction
            field={
              <AppTextField
                placeholder={t('dashboard.quickAddPlaceholder')}
                aria-label={t('dashboard.quickAddTitle')}
                value={wordText}
                onChange={(e) => setWordText(e.target.value)}
                disabled={submitting}
              />
            }
            action={
              <AppButton type="submit" disabled={!wordText.trim() || submitting} loading={submitting} startIcon={<AddRoundedIcon />}>
                {t('dashboard.quickAddBtn')}
              </AppButton>
            }
          />
        </Form>
      </Stack>
    </AppCard>
  );
}
