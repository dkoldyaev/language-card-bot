import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded';
import { Alert, Box } from '@mui/material';
import { useRetryDefinitions } from '../../../shared/hooks/useRetryDefinitions';
import { useTranslation } from '../../../shared/i18n/I18nContext';
import { AppButton } from '../../../shared/ui';
import type { DictionaryWord } from '../../../store/useStore';

/**
 * Words that got no definitions, on the dashboard. Without it a learner whose only words all
 * failed would watch "Preparing your cards…" forever.
 */
export default function CardsProblemNotice({
  words,
  noCardsYet,
  onOpenDictionary,
}: {
  words: DictionaryWord[];
  /** None of the learner's words has a card, so nothing can be practised until this is fixed. */
  noCardsYet: boolean;
  onOpenDictionary: () => void;
}) {
  const { t } = useTranslation();
  const { retry, retrying, failed } = useRetryDefinitions();
  const list = words.map((word) => word.text).join(', ');

  return (
    <Alert severity="warning" data-testid="cards-problem-notice" sx={{ mt: 2, textAlign: 'left' }}>
      {noCardsYet ? t('dashboard.noCardsProblem', { words: list }) : t('dashboard.someCardsProblem', { count: words.length, words: list })}
      {failed && <Box sx={{ mt: 0.5 }}>{t('words.retryFailed')}</Box>}
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 1.5 }}>
        <AppButton
          variant="outline"
          size="small"
          loading={retrying}
          startIcon={<RefreshRoundedIcon fontSize="small" />}
          onClick={() => retry(words.map((word) => word.id))}
        >
          {t('words.retry')}
        </AppButton>
        <AppButton variant="ghost" size="small" onClick={onOpenDictionary}>
          {t('dashboard.fixInDictionary')}
        </AppButton>
      </Box>
    </Alert>
  );
}
