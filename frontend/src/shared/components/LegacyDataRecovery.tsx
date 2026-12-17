import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { migrateLegacyData } from '../../features/auth/api/migrateLegacyData';
import useStore from '../../store/useStore';
import { detectBrowserLanguage, useTranslation } from '../i18n';
import { AppButton, AppCard, CenteredScreen, Heading, Notice, Stack, Text } from '../ui';

interface LegacyDataRecoveryProps {
  createAnonymousSession: () => Promise<void>;
  completeLegacyRecovery: () => void;
}

export default function LegacyDataRecovery({ createAnonymousSession, completeLegacyRecovery }: LegacyDataRecoveryProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasAnonymousSession = useStore((state) => state.profile?.isAnonymous === true);
  const setToken = useStore((state) => state.setToken);
  const setMercureToken = useStore((state) => state.setMercureToken);
  const setProfile = useStore((state) => state.setProfile);

  const continueAnonymously = async () => {
    setLoading(true);
    setError(null);
    try {
      if (!hasAnonymousSession) await createAnonymousSession();
      await migrateLegacyData();
      completeLegacyRecovery();
    } catch (migrationError) {
      console.error('Legacy data migration failed:', migrationError);
      setError(t('auth.recoveryFailed'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <CenteredScreen>
      <AppCard maxWidth="form" padding="spacious">
        <Stack gap="md">
          <Heading size="card" as="h1">
            {t('auth.recoveryTitle')}
          </Heading>
          <Text tone="muted">{t('auth.recoveryDescription')}</Text>
          {error && <Notice tone="error">{error}</Notice>}
          <Stack gap="sm">
            <AppButton onClick={continueAnonymously} loading={loading}>
              {t('auth.recoveryContinue')}
            </AppButton>
            <AppButton
              variant="outline"
              disabled={loading}
              onClick={() => {
                // The local data remains intact; the unfinished anonymous session is not
                // sent to the existing-account login endpoint.
                setToken(null);
                setMercureToken(null);
                setProfile(null);
                navigate(`/${detectBrowserLanguage()}/login`);
              }}
            >
              {t('auth.recoverySignIn')}
            </AppButton>
          </Stack>
        </Stack>
      </AppCard>
    </CenteredScreen>
  );
}
