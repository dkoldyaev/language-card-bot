import { Alert, Box, Button } from '@mui/material';
import { Link as RouterLink, useParams } from 'react-router-dom';
import { useTranslation } from '../../../shared/i18n/I18nContext';
import { radiusTokens, spacingTokens } from '../../../shared/ui/tokens';
import useStore from '../../../store/useStore';

/** Answers an anonymous learner gives before being asked to keep their progress by signing in. */
export const SIGN_IN_NUDGE_AFTER_ANSWERS = 10;

/**
 * Anonymous learners are not asked for an account up front; once they have practised for a
 * while, this suggests signing in so the progress survives a new device or cleared storage.
 */
export default function SignInNudge() {
  const { t } = useTranslation();
  const { locale } = useParams<{ locale: string }>();
  const isAnonymous = useStore((state) => state.profile?.isAnonymous === true);
  const answers = useStore((state) => state.quizAnswerCount);
  const dismissed = useStore((state) => state.signInNudgeDismissed);
  const dismiss = useStore((state) => state.dismissSignInNudge);

  if (!isAnonymous || dismissed || answers < SIGN_IN_NUDGE_AFTER_ANSWERS) return null;

  return (
    <Alert
      severity="info"
      data-testid="sign-in-nudge"
      onClose={dismiss}
      sx={{ mb: spacingTokens.element_group_gap * 2, borderRadius: `${radiusTokens.sm}px` }}
    >
      {t('quiz.signInNudge', { count: answers })}
      <Box component="span" sx={{ display: 'block', mt: 1 }}>
        <Button component={RouterLink} to={`/${locale}/login`} size="small" variant="outlined" color="inherit">
          {t('addWords.signIn')}
        </Button>
      </Box>
    </Alert>
  );
}
