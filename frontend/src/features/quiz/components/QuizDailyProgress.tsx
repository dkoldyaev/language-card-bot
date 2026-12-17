import LocalFireDepartmentRoundedIcon from '@mui/icons-material/LocalFireDepartmentRounded';
import { useEffect } from 'react';
import { useActiveDictionaryId } from '../../../shared/hooks/useActiveDictionaryId';
import { useTranslation } from '../../../shared/i18n/I18nContext';
import { ProgressBar, Stack, Text } from '../../../shared/ui';
import useStore from '../../../store/useStore';
import { fetchDashboardStats } from '../../dashboard/api/dashboard.api';
import { DAILY_CARDS_TARGET } from '../../dashboard/dailyGoal';

/**
 * Today's cards against the daily goal, refreshed after every answer; once the goal is met it
 * says so and invites the learner back tomorrow to keep the streak.
 */
export default function QuizDailyProgress() {
  const { t } = useTranslation();
  const dictionaryId = useActiveDictionaryId();
  const answers = useStore((state) => state.quizAnswerCount);
  const stats = useStore((state) => state.dashboardStats);
  const setStats = useStore((state) => state.setDashboardStats);

  // biome-ignore lint/correctness/useExhaustiveDependencies: each answer changes today's count
  useEffect(() => {
    if (!dictionaryId) return;
    const controller = new AbortController();
    fetchDashboardStats(dictionaryId, controller.signal)
      .then(setStats)
      .catch((error: unknown) => {
        if (error instanceof Error && error.name === 'CanceledError') return;
        console.error('Failed to load today\'s progress:', error);
      });
    return () => controller.abort();
  }, [dictionaryId, answers, setStats]);

  if (!stats) return null;
  const done = stats.todayCount >= DAILY_CARDS_TARGET;

  return (
    <Stack gap="xs" data-testid="quiz-daily-progress">
      <Stack direction="row" gap="xs" align="center" justify="between" wrap>
        <Text variant="small" weight="bold">
          {done ? t('quiz.dailyGoalDone') : t('quiz.dailyProgress', { count: stats.todayCount, target: DAILY_CARDS_TARGET })}
        </Text>
        {stats.streak > 0 && (
          <Stack direction="row" gap="xxs" align="center">
            <Text variant="small" tone="warning" as="span">
              <LocalFireDepartmentRoundedIcon fontSize="inherit" />
            </Text>
            <Text variant="small" tone="muted" as="span">
              {t('dashboard.streakDays', { count: stats.streak })}
            </Text>
          </Stack>
        )}
      </Stack>
      <ProgressBar value={Math.min(100, (stats.todayCount / DAILY_CARDS_TARGET) * 100)} tone={done ? 'success' : 'primary'} />
    </Stack>
  );
}
