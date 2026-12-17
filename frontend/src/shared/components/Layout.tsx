import { Alert, alpha, Box, Button, Typography, useMediaQuery, useTheme } from '@mui/material';
import { useEffect, useRef, useState } from 'react';
import { Outlet, Link as RouterLink, useParams } from 'react-router-dom';
import CreateDictionaryDialog from '../../features/dictionary/components/CreateDictionaryDialog';
import useStore from '../../store/useStore';
import apiClient from '../api/client';
import { useActiveDictionaryId } from '../hooks/useActiveDictionaryId';
import { useDictionaryCapabilities } from '../hooks/useDictionaryCapabilities';
import { isSupportedLocale, useTranslation } from '../i18n/I18nContext';
import { defaultLanguagePair } from '../lib/defaultLanguages';
import { radiusTokens, spacingTokens } from '../ui/tokens';
import DictionarySelector from './DictionarySelector';
import LocaleSwitcher from './LocaleSwitcher';
import Sidebar from './Sidebar';
import ThemeSwitcher from './ThemeSwitcher';

export default function Layout() {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const { t, locale } = useTranslation();
  const { canSwitch: canSwitchDictionaries } = useDictionaryCapabilities();
  const token = useStore((state) => state.token);
  const setDictionary = useStore((state) => state.setDictionary);
  const setAppState = useStore((state) => state.setAppState);
  const setDictionaries = useStore((state) => state.setDictionaries);
  const setActiveDictionaryId = useStore((state) => state.setActiveDictionaryId);
  const setProfile = useStore((state) => state.setProfile);
  const isAnonymous = useStore((state) => state.profile?.isAnonymous === true);
  const activeDictionaryId = useActiveDictionaryId();
  const setIsDictionaryLoading = useStore((state) => state.setIsDictionaryLoading);
  const dictionaries = useStore((state) => state.dictionaries);
  const activeDictionary = dictionaries.find((dictionary) => dictionary.id === activeDictionaryId);
  const hasLoadedDictionaries = useStore((state) => state.dictionariesLoaded);
  const setHasLoadedDictionaries = useStore((state) => state.setDictionariesLoaded);
  const [createDictionaryOpen, setCreateDictionaryOpen] = useState(false);
  // Read at request time: the effect below must not re-run (and re-fetch) when the locale changes.
  // The route's locale is current on the first render; the i18n context catches up in an effect.
  const { locale: routeLocale } = useParams<{ locale: string }>();
  const localeRef = useRef(locale);
  localeRef.current = isSupportedLocale(routeLocale) ? routeLocale : locale;
  const creatingDictionary = useRef(false);

  // Centralized dictionary fetcher: whenever the active dictionary changes (via `/dictionaries`, `/state/sync`, or Mercure), fetch its words.
  useEffect(() => {
    if (!token || !activeDictionaryId) {
      if (!token) setIsDictionaryLoading(false);
      return;
    }
    
    setIsDictionaryLoading(true);
    apiClient.get('/dictionary', { params: { dictionaryId: activeDictionaryId } })
      .then((res) => {
        if (res.data.dictionary) {
          setDictionary(res.data.dictionary, activeDictionaryId, { updateActiveId: false });
        }
      })
      .catch((err) => console.error('Failed to load active dictionary:', err))
      .finally(() => setIsDictionaryLoading(false));

  }, [token, activeDictionaryId, setDictionary, setIsDictionaryLoading]);

  useEffect(() => {
    if (!activeDictionary) return;

    apiClient.get('/preset', { params: { for_language: activeDictionary.targetLanguage } })
      .then((res) => {
        useStore.getState().setPresets(res.data.presets || []);
      })
      .catch((err) => console.error('Failed to load presets:', err));
  }, [activeDictionary]);

  useEffect(() => {
    if (!token) {
      setHasLoadedDictionaries(false);
      return;
    }
    setHasLoadedDictionaries(false);
    apiClient.get('/auth/me')
      .then((res) => {
        if (res.data.user) {
          setProfile(res.data.user);
        }
      })
      .catch((error) => console.error('Failed to refresh user profile:', error));
    apiClient.get('/dictionaries')
      .then((res) => {
        if (!res.data.dictionaries) return;
        setDictionaries(res.data.dictionaries);
        if (res.data.dictionaries.length > 0) {
          setCreateDictionaryOpen(false);
          setHasLoadedDictionaries(true);
          return;
        }

        setDictionary([]);
        setIsDictionaryLoading(false);
        setHasLoadedDictionaries(true);
      })
      .catch((error) => {
        console.error('Failed to load dictionaries:', error);
        setIsDictionaryLoading(false);
      });

    apiClient.post('/state/sync')
      .then((res) => {
        if (res.data.state) {
          setAppState(res.data.state);
        }
      })
      .catch((error) => console.error('Failed to sync state:', error));
  }, [token, setDictionary, setAppState, setDictionaries, setProfile, setIsDictionaryLoading, setHasLoadedDictionaries]);

  // A learner always has a dictionary: a new one gets a ready dictionary instead of a setup form,
  // and so does one who deleted the last. The languages can be changed on the dashboard.
  const hasNoDictionary = hasLoadedDictionaries && dictionaries.length === 0;
  useEffect(() => {
    if (!token || !hasNoDictionary || creatingDictionary.current) return;
    const pair = defaultLanguagePair(localeRef.current);
    if (!pair) {
      setCreateDictionaryOpen(true);
      return;
    }
    // Also keeps StrictMode's second effect run from asking for a second dictionary.
    creatingDictionary.current = true;
    apiClient
      .post('/dictionaries', pair)
      .then((created) => {
        setDictionaries([created.data.dictionary]);
        setActiveDictionaryId(created.data.dictionary.id);
      })
      .catch(async (error) => {
        // Usually a dictionary appeared meanwhile (another tab, a late sync): show what the server has.
        console.error('Failed to create the first dictionary:', error);
        const current = await apiClient.get('/dictionaries');
        if (current.data.dictionaries) setDictionaries(current.data.dictionaries);
      })
      .catch((error) => console.error('Failed to load dictionaries:', error))
      .finally(() => {
        creatingDictionary.current = false;
      });
  }, [token, hasNoDictionary, setDictionaries, setActiveDictionaryId]);

  return (
    <Box sx={{ display: 'flex', minHeight: '100dvh' }}>
      <Sidebar />
      <Box
        component="main"
        sx={{
          flexGrow: 1,
          ml: isMobile ? 0 : '264px',
          pb: isMobile ? '92px' : 0,
          minHeight: '100dvh',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {isMobile ? (
          <Box
            sx={{
              minHeight: 64,
              px: spacingTokens.page_outer_horizontal_padding,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              backgroundColor: (th) => alpha(th.palette.background.default, 0.92),
              borderBottom: '1px solid',
              borderColor: 'divider',
              backdropFilter: 'blur(14px)',
            }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: spacingTokens.element_group_gap }}>
              <Box component="img" src="/favicon.svg" alt="" sx={{ width: 28, height: 28 }} />
              <Typography sx={{ fontWeight: 800, letterSpacing: '-0.035em' }}>CardBot</Typography>
            </Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: spacingTokens.element_group_gap, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              <ThemeSwitcher />
              {canSwitchDictionaries && <DictionarySelector />}
              <LocaleSwitcher />
            </Box>
          </Box>
        ) : (
          <Box
            sx={{
              maxWidth: 1120,
              width: '100%',
              mx: 'auto',
              px: spacingTokens.page_outer_horizontal_padding,
              pt: spacingTokens.page_outer_vertical_padding,
              pb: 0,
              display: 'flex',
              justifyContent: 'flex-end',
              alignItems: 'center',
              gap: spacingTokens.element_group_gap * 1.5,
              flexWrap: 'wrap',
            }}
          >
            <ThemeSwitcher />
            {canSwitchDictionaries && <DictionarySelector />}
            <LocaleSwitcher />
          </Box>
        )}

        <Box
          sx={{
            maxWidth: 1120,
            width: '100%',
            mx: 'auto',
            px: spacingTokens.page_outer_horizontal_padding,
            py: spacingTokens.page_outer_vertical_padding,
            flexGrow: 1,
          }}
        >
          {isAnonymous && (
            <Alert
              severity="info"
              data-testid="guest-banner"
              action={
                <Button
                  component={RouterLink}
                  to={`/${locale}/login`}
                  color="inherit"
                  size="small"
                  variant="outlined"
                  data-testid="guest-banner-auth-btn"
                  sx={{ borderRadius: `${radiusTokens.sm}px`, fontWeight: 700, textTransform: 'none', whiteSpace: 'nowrap' }}
                >
                  {t('guest.bannerAction')}
                </Button>
              }
              sx={{
                borderRadius: `${radiusTokens.lg}px`,
                mb: spacingTokens.section_header_gap * 1.5,
                alignItems: 'center',
                // On a phone the button moves under the text instead of squeezing it into a column.
                flexWrap: 'wrap',
                '& .MuiAlert-message': { flex: '1 1 220px' },
                '& .MuiAlert-action': { ml: 'auto', mr: 0, pl: { xs: 0, sm: 2 } },
                backgroundColor: (th) => th.palette.mode === 'dark' ? alpha(th.palette.info.main, 0.15) : '#EBF5FF',
              }}
            >
              {t('guest.bannerText')}
            </Alert>
          )}

          <Outlet />
        </Box>
      </Box>
      <CreateDictionaryDialog
        open={hasLoadedDictionaries && createDictionaryOpen}
        onClose={() => setCreateDictionaryOpen(false)}
      />
    </Box>
  );
}
