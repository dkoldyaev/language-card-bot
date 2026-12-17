import { Alert } from '@mui/material';
import { useTranslation } from '../../../shared/i18n/I18nContext';
import { radiusTokens, spacingTokens } from '../../../shared/ui/tokens';
import useStore from '../../../store/useStore';

/** How a card is answered, for a learner who has not answered one yet. */
export default function QuizIntro() {
  const { t } = useTranslation();
  const answers = useStore((state) => state.quizAnswerCount);
  const dismissed = useStore((state) => state.quizIntroDismissed);
  const dismiss = useStore((state) => state.dismissQuizIntro);

  if (dismissed || answers > 0) return null;

  return (
    <Alert
      severity="info"
      data-testid="quiz-intro"
      onClose={dismiss}
      sx={{ mb: spacingTokens.element_group_gap * 2, borderRadius: `${radiusTokens.sm}px` }}
    >
      {t('quiz.introText')}
    </Alert>
  );
}
