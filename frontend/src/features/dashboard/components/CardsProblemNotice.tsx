import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded';
import { useRetryDefinitions } from '../../../shared/hooks/useRetryDefinitions';
import { useTranslation } from '../../../shared/i18n/I18nContext';
import { AppButton, Notice, Text } from '../../../shared/ui';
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
    <Notice
      tone="warning"
      data-testid="cards-problem-notice"
      actions={
        <>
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
        </>
      }
    >
      {noCardsYet ? t('dashboard.noCardsProblem', { words: list }) : t('dashboard.someCardsProblem', { count: words.length, words: list })}
      {failed && <Text variant="small" tone="inherit">{t('words.retryFailed')}</Text>}
    </Notice>
  );
}
