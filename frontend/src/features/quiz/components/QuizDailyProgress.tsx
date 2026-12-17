import LocalFireDepartmentRoundedIcon from '@mui/icons-material/LocalFireDepartmentRounded';
import { Box, LinearProgress, Typography } from '@mui/material';
import { useEffect } from 'react';
import { useActiveDictionaryId } from '../../../shared/hooks/useActiveDictionaryId';
import { useTranslation } from '../../../shared/i18n/I18nContext';
import { spacingTokens } from '../../../shared/ui/tokens';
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
    <Box data-testid="quiz-daily-progress" sx={{ mb: spacingTokens.element_group_gap * 2 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, mb: 0.75, flexWrap: 'wrap' }}>
        <Typography variant="body2" sx={{ fontWeight: 700 }}>
          {done
            ? t('quiz.dailyGoalDone')
            : t('quiz.dailyProgress', { count: stats.todayCount, target: DAILY_CARDS_TARGET })}
        </Typography>
        {stats.streak > 0 && (
          <Typography variant="body2" color="text.secondary" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
            <LocalFireDepartmentRoundedIcon fontSize="small" color="warning" />
            {t('dashboard.streakDays', { count: stats.streak })}
          </Typography>
        )}
      </Box>
      <LinearProgress
        variant="determinate"
        color={done ? 'success' : 'primary'}
        value={Math.min(100, (stats.todayCount / DAILY_CARDS_TARGET) * 100)}
        sx={{ height: 6, borderRadius: 3 }}
      />
    </Box>
  );
}
