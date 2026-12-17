import CheckCircleOutlineRoundedIcon from '@mui/icons-material/CheckCircleOutlineRounded';
import SchoolRoundedIcon from '@mui/icons-material/SchoolRounded';
import WarningAmberRoundedIcon from '@mui/icons-material/WarningAmberRounded';
import { useSectionPath } from '../../../shared/hooks/useSectionPath';
import { useTranslation } from '../../../shared/i18n/I18nContext';
import { AppButton, AppCard, AppChip, CardHeader, IconBadge, ListRow, Stack } from '../../../shared/ui';
import type { NeedsAttentionWord } from '../../../store/useStore';

interface NeedsAttentionWidgetProps {
  items: NeedsAttentionWord[];
}

export default function NeedsAttentionWidget({ items }: NeedsAttentionWidgetProps) {
  const { t } = useTranslation();
  const sectionPath = useSectionPath();

  if (items.length === 0) {
    return (
      <AppCard padding="compact">
        <CardHeader
          icon={<IconBadge icon={<CheckCircleOutlineRoundedIcon />} tone="success" />}
          title={t('dashboard.needsAttentionTitle')}
          subtitle={t('dashboard.noMistakes')}
        />
      </AppCard>
    );
  }

  return (
    <AppCard padding="compact">
      <CardHeader
        icon={<IconBadge icon={<WarningAmberRoundedIcon />} tone="danger" />}
        title={t('dashboard.needsAttentionTitle')}
        subtitle={t('dashboard.needsAttentionDesc', { count: items.length })}
        action={
          <AppButton size="small" variant="outline" startIcon={<SchoolRoundedIcon fontSize="small" />} to={sectionPath('quiz')}>
            {t('dashboard.practiceMistakesBtn')}
          </AppButton>
        }
      />
      <Stack gap="xs">
        {items.map((item) => (
          <ListRow
            key={item.wordId}
            title={item.text}
            subtitle={item.translation || item.definition || undefined}
            trailing={<AppChip variant="danger" label={t('dashboard.mistakesCount', { count: item.errorCount })} />}
          />
        ))}
      </Stack>
    </AppCard>
  );
}
