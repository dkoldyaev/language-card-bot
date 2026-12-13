import { Alert, Button } from '@mui/material';
import { Link as RouterLink, useParams } from 'react-router-dom';
import type { AddWordsFeedback } from '../hooks/useAddWords';
import { useTranslation } from '../i18n/I18nContext';
import { radiusTokens, spacingTokens } from '../ui/tokens';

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
    <Alert
      severity={feedback.severity}
      data-testid="add-words-feedback"
      onClose={onClose}
      action={
        feedback.suggestSignIn ? (
          <Button component={RouterLink} to={`/${routeLocale ?? locale}/login`} color="inherit" size="small">
            {t('addWords.signIn')}
          </Button>
        ) : undefined
      }
      sx={{ mb: spacingTokens.element_group_gap * 1.5, borderRadius: `${radiusTokens.sm}px` }}
    >
      {feedback.message}
    </Alert>
  );
}
