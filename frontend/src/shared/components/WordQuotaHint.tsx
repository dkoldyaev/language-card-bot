import { Link, Typography } from '@mui/material';
import { Link as RouterLink, useParams } from 'react-router-dom';
import type { WordQuota } from '../hooks/useAddWords';
import { useTranslation } from '../i18n/I18nContext';

/** How many free words an anonymous learner has left today, with the way to lift the limit. */
export default function WordQuotaHint({ quota }: { quota: WordQuota | null }) {
  const { t } = useTranslation();
  const { locale } = useParams<{ locale: string }>();
  if (!quota) return null;

  return (
    <Typography
      variant="caption"
      component="p"
      data-testid="word-quota-hint"
      sx={{ color: quota.remaining === 0 ? 'warning.dark' : 'text.secondary', mb: 1.5 }}
    >
      {quota.remaining === 0
        ? t('addWords.quotaNoneLeft')
        : t('addWords.quotaLeft', { remaining: quota.remaining, limit: quota.limit })}{' '}
      <Link component={RouterLink} to={`/${locale}/login`} sx={{ fontWeight: 700 }}>
        {t('addWords.quotaSignIn')}
      </Link>
    </Typography>
  );
}
