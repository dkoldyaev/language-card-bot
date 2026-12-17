import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded';
import { type DictionaryWord, isRetryableStatus } from '../../store/useStore';
import { useRetryDefinitions } from '../hooks/useRetryDefinitions';
import { useTranslation } from '../i18n/I18nContext';
import { AppButton, AppChip, AppIconButton, Notice, Stack, Text, useIsPhone } from '../ui';

/**
 * A word that got no definitions says why and offers a retry: on its row (`summary`) and,
 * when opened, with what the learner can do about it (`details`).
 */
export default function WordDefinitionsProblem({ word, variant }: { word: DictionaryWord; variant: 'summary' | 'details' }) {
  const { t } = useTranslation();
  const { retry, retrying, failed } = useRetryDefinitions();
  const phone = useIsPhone();

  if (!isRetryableStatus(word.definitionsStatus)) return null;
  const notFound = word.definitionsStatus === 'NOT_FOUND';
  const retryLabel = t('words.retryAria', { word: word.text });
  const onRetry = (event: React.MouseEvent) => {
    // On the row, the button must not open or close the card.
    event.stopPropagation();
    retry([word.id]);
  };

  if (variant === 'summary') {
    return (
      <Stack as="span" direction="row" align="center" gap="xs" data-testid="word-definitions-problem" data-status={word.definitionsStatus}>
        <AppChip variant="warning" label={notFound ? t('words.notFoundChip') : t('words.failedChip')} />
        {/* On a phone the row has no room for a labelled button. */}
        {phone ? (
          <AppIconButton size="small" component="span" tooltip={retryLabel} disabled={retrying} onClick={onRetry}>
            <RefreshRoundedIcon />
          </AppIconButton>
        ) : (
          <AppButton
            variant="outline"
            size="small"
            component="span"
            loading={retrying}
            startIcon={<RefreshRoundedIcon fontSize="small" />}
            onClick={onRetry}
            aria-label={retryLabel}
          >
            {t('words.retry')}
          </AppButton>
        )}
      </Stack>
    );
  }

  return (
    <Notice tone="warning">
      {notFound ? t('words.notFoundHelp') : t('words.failedHelp')}
      {failed && <Text variant="small" tone="inherit">{t('words.retryFailed')}</Text>}
    </Notice>
  );
}
