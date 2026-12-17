import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded';
import { Alert, Box, Chip } from '@mui/material';
import { type DictionaryWord, isRetryableStatus } from '../../store/useStore';
import { useRetryDefinitions } from '../hooks/useRetryDefinitions';
import { useTranslation } from '../i18n/I18nContext';
import { AppButton } from '../ui';

/**
 * A word that got no definitions says why and offers a retry: on its row (`summary`) and,
 * when opened, with what the learner can do about it (`details`).
 */
export default function WordDefinitionsProblem({ word, variant }: { word: DictionaryWord; variant: 'summary' | 'details' }) {
  const { t } = useTranslation();
  const { retry, retrying, failed } = useRetryDefinitions();

  if (!isRetryableStatus(word.definitionsStatus)) return null;
  const notFound = word.definitionsStatus === 'NOT_FOUND';

  const retryButton = (
    <AppButton
      variant="outline"
      size="small"
      component="span"
      loading={retrying}
      startIcon={<RefreshRoundedIcon fontSize="small" />}
      onClick={(event: React.MouseEvent) => {
        // On the row, the button must not open or close the card.
        event.stopPropagation();
        retry([word.id]);
      }}
      aria-label={t('words.retryAria', { word: word.text })}
      sx={{ mr: 1, whiteSpace: 'nowrap' }}
    >
      {t('words.retry')}
    </AppButton>
  );

  if (variant === 'summary') {
    return (
      <Box component="span" data-testid="word-definitions-problem" data-status={word.definitionsStatus} sx={{ display: 'inline-flex', alignItems: 'center' }}>
        <Chip
          size="small"
          color="warning"
          label={notFound ? t('words.notFoundChip') : t('words.failedChip')}
          sx={{ mr: 1, fontWeight: 600, fontSize: '0.7rem' }}
        />
        {retryButton}
      </Box>
    );
  }

  return (
    <Alert severity="warning" sx={{ mb: 2 }}>
      {notFound ? t('words.notFoundHelp') : t('words.failedHelp')}
      {failed && <Box sx={{ mt: 0.5 }}>{t('words.retryFailed')}</Box>}
    </Alert>
  );
}
