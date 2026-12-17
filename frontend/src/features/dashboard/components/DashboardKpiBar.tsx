import LocalFireDepartmentRoundedIcon from '@mui/icons-material/LocalFireDepartmentRounded';
import MenuBookRoundedIcon from '@mui/icons-material/MenuBookRounded';
import PsychologyRoundedIcon from '@mui/icons-material/PsychologyRounded';
import TrackChangesRoundedIcon from '@mui/icons-material/TrackChangesRounded';
import { useTranslation } from '../../../shared/i18n/I18nContext';
import { Grid, StatCard } from '../../../shared/ui';
import type { DashboardStats } from '../../../store/useStore';
import { DAILY_CARDS_TARGET } from '../dailyGoal';

interface DashboardKpiBarProps {
  stats: DashboardStats;
}

export default function DashboardKpiBar({ stats }: DashboardKpiBarProps) {
  const { t } = useTranslation();
  const todayProgress = Math.min(100, Math.round((stats.todayCount / DAILY_CARDS_TARGET) * 100));

  return (
    <Grid columns={{ xs: 1, sm: 2, lg: 4 }}>
      <StatCard
        icon={<LocalFireDepartmentRoundedIcon />}
        tone={stats.streak > 0 ? 'streak' : 'neutral'}
        title={t('dashboard.streakTitle')}
        value={stats.streak > 0 ? t('dashboard.streakDays', { count: stats.streak }) : t('dashboard.streakStart')}
        subtitle={t('dashboard.streakDesc')}
        data-testid="kpi-streak"
      />
      <StatCard
        icon={<TrackChangesRoundedIcon />}
        tone="success"
        title={t('dashboard.todayGoal')}
        value={
          stats.todayCount >= DAILY_CARDS_TARGET
            ? t('dashboard.todayDone')
            : t('dashboard.todayCards', { count: stats.todayCount, target: DAILY_CARDS_TARGET })
        }
        progress={todayProgress}
        progressTone="success"
        data-testid="kpi-today-goal"
      />
      <StatCard
        icon={<PsychologyRoundedIcon />}
        tone="info"
        title={t('dashboard.masteryTitle')}
        value={t('dashboard.masteredCount', { count: stats.mastery.masteredWords })}
        subtitle={`${t('dashboard.learningCount', { count: stats.mastery.learningWords })} • ${t('dashboard.newCount', { count: stats.mastery.newWords })}`}
        data-testid="kpi-mastery"
      />
      <StatCard
        icon={<MenuBookRoundedIcon />}
        tone="preset"
        title={t('dashboard.yourDeck')}
        value={`${stats.totalWords} ${t('dashboard.wordsSaved')}`}
        subtitle={`${stats.totalDefinitions} ${t('dashboard.definitions')}`}
        data-testid="kpi-deck"
      />
    </Grid>
  );
}
