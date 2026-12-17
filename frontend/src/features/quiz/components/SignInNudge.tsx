import { useParams } from 'react-router-dom';
import { useTranslation } from '../../../shared/i18n/I18nContext';
import { AppButton, Notice } from '../../../shared/ui';
import useStore from '../../../store/useStore';

/**
 * Anonymous learners are not asked for an account up front. Their first correct answer, when
 * there is something worth keeping, is when this suggests signing in, so the progress survives
 * a new device or cleared storage.
 */
export default function SignInNudge() {
  const { t } = useTranslation();
  const { locale } = useParams<{ locale: string }>();
  const isAnonymous = useStore((state) => state.profile?.isAnonymous === true);
  const successes = useStore((state) => state.quizSuccessCount);
  const dismissed = useStore((state) => state.signInNudgeDismissed);
  const dismiss = useStore((state) => state.dismissSignInNudge);

  if (!isAnonymous || dismissed || successes === 0) return null;

  return (
    <Notice
      tone="info"
      data-testid="sign-in-nudge"
      onClose={dismiss}
      actions={
        <AppButton to={`/${locale}/login`} size="small" variant="outline">
          {t('addWords.signIn')}
        </AppButton>
      }
    >
      {t('quiz.signInNudge')}
    </Notice>
  );
}
