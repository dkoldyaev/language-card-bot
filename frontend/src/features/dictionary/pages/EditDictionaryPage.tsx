import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { useParams } from 'react-router-dom';
import { useTranslation } from '../../../shared/i18n/I18nContext';
import { AppButton, PageContainer, PageHeader } from '../../../shared/ui';

export default function EditDictionaryPage() {
  const { locale, dictId } = useParams<{ locale: string; dictId: string }>();
  const { t } = useTranslation();

  if (!dictId) {
    throw new Error('EditDictionaryPage: route param "dictId" is missing');
  }

  return (
    <PageContainer size="default">
      <AppButton variant="link" startIcon={<ArrowBackIcon />} to={`/${locale}/dictionary/${dictId}`}>
        {t('nav.dictionary')}
      </AppButton>
      <PageHeader title={t('dictionary.editSettingsTitle')} subtitle={t('dictionary.editSettingsDesc', { id: dictId })} />
    </PageContainer>
  );
}
