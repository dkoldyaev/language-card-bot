import { Link as RouterLink, useParams } from 'react-router-dom';
import type { AddWordsFeedback } from '../hooks/useAddWords';
import { useTranslation } from '../i18n/I18nContext';
import { AppButton, Notice } from '../ui';

interface AddWordsFeedbackAlertProps {
  feedback: AddWordsFeedback | null;
  onClose: () => void;
}

/** The result of adding words, with a way to sign in when the free daily limit was hit. */
export default function AddWordsFeedbackAlert({ feedback, onClose }: AddWordsFeedbackAlertProps) {
  const { t, locale } = useTranslation();
  const { locale: routeLocale } = useParams<{ locale: string }>();
  if (!feedback) return null;

  return (
    <Notice
      tone={feedback.severity}
      data-testid="add-words-feedback"
      onClose={onClose}
      sideAction={
        feedback.suggestSignIn ? (
          <AppButton variant="link" size="small" component={RouterLink} to={`/${routeLocale ?? locale}/login`}>
            {t('addWords.signIn')}
          </AppButton>
        ) : undefined
      }
    >
      {feedback.message}
    </Notice>
  );
}
