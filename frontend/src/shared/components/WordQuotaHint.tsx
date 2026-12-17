import { useParams } from 'react-router-dom';
import type { WordQuota } from '../hooks/useAddWords';
import { useTranslation } from '../i18n/I18nContext';
import { Text, TextLink } from '../ui';

/** How many free words an anonymous learner has left today, with the way to lift the limit. */
export default function WordQuotaHint({ quota }: { quota: WordQuota | null }) {
  const { t } = useTranslation();
  const { locale } = useParams<{ locale: string }>();
  if (!quota) return null;

  return (
    <Text variant="caption" as="p" tone={quota.remaining === 0 ? 'warning' : 'muted'} data-testid="word-quota-hint">
      {quota.remaining === 0
        ? t('addWords.quotaNoneLeft')
        : t('addWords.quotaLeft', { remaining: quota.remaining, limit: quota.limit })}{' '}
      <TextLink to={`/${locale}/login`}>{t('addWords.quotaSignIn')}</TextLink>
    </Text>
  );
}
