import { useTranslation } from '../i18n';
import { AppButton, AppCard, CenteredScreen, Heading, Stack, Text } from '../ui';

/** Shown instead of a blank page when the session cannot be started (e.g. the API is unreachable). */
export default function AppStartError({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation();

  return (
    <CenteredScreen>
      <AppCard maxWidth="form" padding="spacious" role="alert">
        <Stack gap="md" align="center">
          <Heading size="card" as="h1" align="center">
            {t('app.startErrorTitle')}
          </Heading>
          <Text tone="muted" align="center">
            {t('app.startErrorDesc')}
          </Text>
          <AppButton onClick={onRetry} data-testid="app-start-retry">
            {t('app.retry')}
          </AppButton>
        </Stack>
      </AppCard>
    </CenteredScreen>
  );
}
