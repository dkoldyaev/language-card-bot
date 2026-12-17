import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded';
import { type CredentialResponse, GoogleLogin, GoogleOAuthProvider } from '@react-oauth/google';
import { isAxiosError } from 'axios';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import apiClient from '../../../shared/api/client';
import LocaleSwitcher from '../../../shared/components/LocaleSwitcher';
import ThemeSwitcher from '../../../shared/components/ThemeSwitcher';
import type { LanguageCode } from '../../../shared/i18n';
import { getInitialBaseLanguage, saveBaseLanguage } from '../../../shared/i18n/helpers';
import { useTranslation } from '../../../shared/i18n/I18nContext';
import { trackEvent } from '../../../shared/lib/analytics';
import { hasLegacyLocalData } from '../../../shared/lib/storage';
import {
  AppButton,
  AppCard,
  AppDialog,
  AppTextField,
  BrandMark,
  CenteredScreen,
  Divider,
  Form,
  Heading,
  InlineSpinner,
  Notice,
  Stack,
  Text,
} from '../../../shared/ui';
import useStore, { type UserProfile } from '../../../store/useStore';
import ActiveDictionaryLanguagesForm from '../../dictionary/components/ActiveDictionaryLanguagesForm';
import { migrateLegacyData } from '../api/migrateLegacyData';

interface AuthUserData extends UserProfile {
  isNewUser?: boolean;
}

interface AuthData {
  token: string;
  mercureToken?: string;
  user: AuthUserData;
}

function AuthContent({ isTestAuth }: { isTestAuth: boolean }) {
  const { t, locale } = useTranslation();
  const location = useLocation();
  const previousPathname = useRef(location.pathname);
  const navigate = useNavigate();

  const isRegisterRoute = location.pathname.endsWith('/register');

  const [username, setUsername] = useState('');
  const [baseLanguage, setBaseLanguage] = useState<LanguageCode | null>(null);
  const [targetLanguage, setTargetLanguage] = useState<LanguageCode>(getInitialBaseLanguage(locale));
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [registrationSuccess, setRegistrationSuccess] = useState(false);
  const [showLegacyImport, setShowLegacyImport] = useState(false);

  // Google OAuth specific states
  const [needsProfileCompletion, setNeedsProfileCompletion] = useState(false);
  const [tempToken, setTempToken] = useState<string | null>(null);

  const token = useStore((state) => state.token);
  const profile = useStore((state) => state.profile);
  const setToken = useStore((state) => state.setToken);
  const setMercureToken = useStore((state) => state.setMercureToken);
  const setProfile = useStore((state) => state.setProfile);
  useEffect(() => {
    if (token && !profile?.isAnonymous && !showLegacyImport) {
      navigate(`/${locale}`, { replace: true });
    }
  }, [navigate, profile?.isAnonymous, showLegacyImport, token, locale]);

  const completeLogin = (authData: AuthData) => {
    trackEvent('Sign In');
    setToken(authData.token);
    if (authData.mercureToken) setMercureToken(authData.mercureToken);
    setProfile({
      id: authData.user.id,
      username: authData.user.username,
      email: authData.user.email,
      name: authData.user.name,
      picture: authData.user.picture,
      isAnonymous: authData.user.isAnonymous,
    });
    if (!profile?.isAnonymous && hasLegacyLocalData()) {
      setShowLegacyImport(true);
      return;
    }
    navigate(`/${locale}`);
  };

  const importLegacyData = async () => {
    setLoading(true);
    setError(null);
    try {
      await migrateLegacyData();
      setShowLegacyImport(false);
      navigate(`/${locale}`);
    } catch (migrationError) {
      console.error('Legacy data migration failed:', migrationError);
      setError(t('auth.recoveryFailed'));
    } finally {
      setLoading(false);
    }
  };

  const discardLegacyData = () => {
    useStore.getState().clearGuestData();
    setShowLegacyImport(false);
    navigate(`/${locale}`);
  };

  const handleChangeBaseLanguage = (language: LanguageCode) => {
    setBaseLanguage(language);
    saveBaseLanguage(language);
  };

  useEffect(() => {
    if (previousPathname.current === location.pathname) {
      return;
    }

    previousPathname.current = location.pathname;
    setError(null);
    setRegistrationSuccess(false);
  }, [location.pathname]);

  // ==========================================
  // GOOGLE OAUTH HANDLERS
  // ==========================================
  const handleGoogleSuccess = async (credentialResponse: CredentialResponse) => {
    setError(null);
    setLoading(true);

    try {
      const response = await apiClient.post('/auth/google', {
        credential: credentialResponse.credential,
      });

      const { token, mercureToken, user } = response.data;

      if (user.isNewUser && !profile?.isAnonymous) {
        setTempToken(token);
        setNeedsProfileCompletion(true);
      } else {
        completeLogin({ token, mercureToken, user });
      }
    } catch (err: unknown) {
      console.error('Auth error', isAxiosError(err) ? err.response?.data : err);
      const message = isAxiosError<{ error?: string }>(err) ? err.response?.data?.error : undefined;
      setError(message || t('auth.authFailed'));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleError = () => {
    setError(t('auth.googleLoginFailed'));
  };

  const handleProfileCompletion = async () => {
    if (!baseLanguage || !targetLanguage) {
      setError(t('auth.selectBothLanguages'));
      return;
    }

    if (!tempToken) return;

    setLoading(true);
    try {
      setToken(tempToken);
      const meResponse = await apiClient.get('/auth/me', {
        headers: { Authorization: `Bearer ${tempToken}` },
      });
      setProfile(meResponse.data.user);
      trackEvent('Sign Up');
      navigate(`/${locale}`);
    } catch (err: unknown) {
      console.error('Profile completion error', err);
      setError(t('auth.profileSetupFailed'));
    } finally {
      setLoading(false);
    }
  };

  // ==========================================
  // TEST USERNAME AUTH HANDLERS
  // ==========================================
  const handleTestAuthSubmit = async () => {
    if (!username.trim()) {
      setError(t('auth.enterUsername'));
      return;
    }

    setError(null);
    setLoading(true);

    try {
      if (!isRegisterRoute) {
        // Login
        const response = await apiClient.post('/auth/login', { username: username.trim() });
        const { token, mercureToken, user } = response.data;
        completeLogin({ token, mercureToken, user });
      } else {
        // Registration
        const response = await apiClient.post('/auth/register', { username: username.trim() });
        const { token, mercureToken, user } = response.data;
        trackEvent('Sign Up');
        completeLogin({ token, mercureToken, user });
      }
    } catch (err: unknown) {
      console.error('Auth error', isAxiosError(err) ? err.response?.data : err);
      const message = isAxiosError<{ error?: string }>(err) ? err.response?.data?.error : undefined;
      setError(message || t('auth.authFailed'));
    } finally {
      setLoading(false);
    }
  };

  const heading = (eyebrow: string, title: string, description: string) => (
    <Stack gap="xs">
      <Text variant="eyebrow" tone="secondary">
        {eyebrow}
      </Text>
      <Heading size="hero" as="h1">
        {title}
      </Heading>
      <Text tone="muted">{description}</Text>
    </Stack>
  );

  return (
    <CenteredScreen>
      <Stack gap="lg" fullWidth>
        <Stack direction="row" align="center" justify="between" gap="sm">
          <BrandMark name="CardBot" subtitle={t('auth.brandSubtitle')} logoSrc="/favicon.svg" />
          <Stack direction="row" align="center" gap="xs">
            <ThemeSwitcher />
            <LocaleSwitcher />
          </Stack>
        </Stack>

        <AppCard maxWidth="form" padding="spacious">
          <Stack gap="lg">
            {isTestAuth ? (
              <>
                {heading(
                  isRegisterRoute ? t('auth.createAccountOverline') : t('auth.welcomeBackOverline'),
                  isRegisterRoute ? t('auth.createAccountTitle') : t('auth.loginTitle'),
                  isRegisterRoute ? t('auth.createAccountDesc') : t('auth.loginDesc'),
                )}
                {error && <Notice tone="error">{error}</Notice>}
                {registrationSuccess ? (
                  <Stack gap="md" align="center">
                    <Notice tone="success">{t('auth.registrationSuccess')}</Notice>
                    <AppButton to={`/${locale}/login`} variant="secondary">
                      {t('auth.backToLogin')}
                    </AppButton>
                  </Stack>
                ) : (
                  <Form onSubmit={handleTestAuthSubmit}>
                    <AppTextField
                      label={t('auth.usernameLabel')}
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      disabled={loading}
                      autoComplete="username"
                      autoFocus
                    />
                    <AppButton type="submit" variant="secondary" size="large" disabled={loading} loading={loading} endIcon={<ArrowForwardRoundedIcon />}>
                      {isRegisterRoute ? t('auth.submitRegister') : t('auth.submitLogin')}
                    </AppButton>
                    <AppButton variant="ghost" to={isRegisterRoute ? `/${locale}/login` : `/${locale}/register`}>
                      {isRegisterRoute ? t('auth.loginInstead') : t('auth.signUp')}
                    </AppButton>
                  </Form>
                )}
              </>
            ) : (
              <>
                {heading(
                  needsProfileCompletion ? t('auth.step2Overline') : t('auth.welcomeOverline'),
                  needsProfileCompletion ? t('auth.googleStep2Title') : t('auth.googleWelcomeTitle'),
                  needsProfileCompletion ? t('auth.googleStep2Desc') : t('auth.googleWelcomeDesc'),
                )}
                {error && <Notice tone="error">{error}</Notice>}
                {needsProfileCompletion ? (
                  <Stack gap="md">
                    <ActiveDictionaryLanguagesForm
                      targetLanguage={targetLanguage}
                      baseLanguage={baseLanguage}
                      onTargetLanguageChange={setTargetLanguage}
                      onBaseLanguageChange={handleChangeBaseLanguage}
                      disabled={loading}
                    />
                    <AppButton
                      variant="secondary"
                      size="large"
                      onClick={handleProfileCompletion}
                      disabled={loading}
                      loading={loading}
                      endIcon={<ArrowForwardRoundedIcon />}
                    >
                      {t('auth.continue')}
                    </AppButton>
                  </Stack>
                ) : loading ? (
                  <Stack align="center">
                    <InlineSpinner />
                  </Stack>
                ) : (
                  <GoogleLogin
                    onSuccess={handleGoogleSuccess}
                    onError={handleGoogleError}
                    theme="outline"
                    size="large"
                    shape="rectangular"
                    text="continue_with"
                    width="100%"
                  />
                )}
              </>
            )}

            <Stack gap="none" align="center">
              <Divider spacing="none" />
              <AppButton variant="ghost" size="small" to={`/${locale}`} data-testid="continue-as-guest-btn">
                {t('guest.continueWithoutAuth')}
              </AppButton>
            </Stack>
          </Stack>
        </AppCard>
      </Stack>

      <AppDialog
        open={showLegacyImport}
        size="xs"
        title={t('auth.recoveryTitle')}
        description={t('auth.recoveryDescription')}
        actions={
          <Stack gap="xs" fullWidth>
            <AppButton onClick={importLegacyData} disabled={loading}>
              {t('guest.mergeConfirm')}
            </AppButton>
            <AppButton variant="ghost" onClick={discardLegacyData} disabled={loading}>
              {t('guest.mergeDiscard')}
            </AppButton>
          </Stack>
        }
      />
    </CenteredScreen>
  );
}

export default function Auth() {
  const authProvider = import.meta.env.VITE_AUTH_PROVIDER;
  if (authProvider === 'test-username') {
    return <AuthContent isTestAuth />;
  }
  if (authProvider !== 'google') {
    throw new Error(`VITE_AUTH_PROVIDER must be "google" or "test-username", got "${authProvider}"`);
  }
  // Only Google sign-in needs a client id
  const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
  if (!googleClientId) {
    throw new Error('VITE_GOOGLE_CLIENT_ID is required when VITE_AUTH_PROVIDER=google');
  }
  return (
    <GoogleOAuthProvider clientId={googleClientId}>
      <AuthContent isTestAuth={false} />
    </GoogleOAuthProvider>
  );
}
