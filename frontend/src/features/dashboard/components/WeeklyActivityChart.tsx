import BarChartRoundedIcon from '@mui/icons-material/BarChartRounded';
import { useTranslation } from '../../../shared/i18n/I18nContext';
import { AppCard, BarChart, CardHeader, IconBadge } from '../../../shared/ui';
import type { DayActivity } from '../../../store/useStore';

interface WeeklyActivityChartProps {
  activity: DayActivity[];
}

export default function WeeklyActivityChart({ activity }: WeeklyActivityChartProps) {
  const { t } = useTranslation();

  return (
    <AppCard padding="compact">
      <CardHeader icon={<IconBadge icon={<BarChartRoundedIcon />} tone="info" />} title={t('dashboard.weeklyTitle')} subtitle={t('dashboard.weeklyCards')} />
      <BarChart
        aria-label={t('dashboard.weeklyTitle')}
        minScale={5}
        bars={activity.map((day, index) => ({
          key: day.date,
          label: day.dayLabel,
          value: day.count,
          highlighted: index === activity.length - 1,
          tooltip: `${day.dayLabel}: ${day.count} ${t('dashboard.weeklyCards')}`,
        }))}
      />
    </AppCard>
  );
}
