import TuneRoundedIcon from '@mui/icons-material/TuneRounded';
import { useTranslation } from '../../../shared/i18n';
import { type LanguageCode, SUPPORTED_LANGUAGES } from '../../../shared/i18n/types';
import { AppCard, AppSelect, CardHeader, IconBadge, Stack } from '../../../shared/ui';

interface ActiveDictionaryLanguagesFormProps {
  targetLanguage: LanguageCode | null;
  baseLanguage: LanguageCode | null;
  onTargetLanguageChange: (value: LanguageCode) => void;
  onBaseLanguageChange: (value: LanguageCode) => void;
  disabled?: boolean;
}

export default function ActiveDictionaryLanguagesForm({
  targetLanguage,
  baseLanguage,
  onTargetLanguageChange,
  onBaseLanguageChange,
  disabled = false,
}: ActiveDictionaryLanguagesFormProps) {
  const { t } = useTranslation();
  const options = SUPPORTED_LANGUAGES.map((code) => ({ value: code, label: t(`languages.${code}`) }));

  return (
    <AppCard variant="flat" padding="compact">
      <CardHeader
        icon={<IconBadge icon={<TuneRoundedIcon />} tone="secondary" size="small" />}
        title={t('languages.dictionaryLanguagesTitle')}
        subtitle={t('languages.dictionaryLanguagesDesc')}
      />
      <Stack gap="md">
        <AppSelect
          label={t('languages.targetLangLabel')}
          value={targetLanguage ?? ''}
          options={options}
          onChange={onTargetLanguageChange}
          disabled={disabled}
          width="full"
          inputTestId="learned-language-select"
        />
        <AppSelect
          label={t('languages.nativeLangLabel')}
          value={baseLanguage ?? ''}
          options={options}
          onChange={onBaseLanguageChange}
          disabled={disabled}
          width="full"
          inputTestId="base-language-select"
        />
      </Stack>
    </AppCard>
  );
}
