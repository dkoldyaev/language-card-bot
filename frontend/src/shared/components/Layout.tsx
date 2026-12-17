import { useEffect, useRef, useState } from 'react';
import { Outlet, useParams } from 'react-router-dom';
import CreateDictionaryDialog from '../../features/dictionary/components/CreateDictionaryDialog';
import useStore from '../../store/useStore';
import apiClient from '../api/client';
import { useActiveDictionaryId } from '../hooks/useActiveDictionaryId';
import { useDictionaryCapabilities } from '../hooks/useDictionaryCapabilities';
import { useShellNavigation } from '../hooks/useShellNavigation';
import { isSupportedLocale, useTranslation } from '../i18n/I18nContext';
import { defaultLanguagePair } from '../lib/defaultLanguages';
import { AppButton, AppShell, Notice } from '../ui';
import DictionarySelector from './DictionarySelector';
import LocaleSwitcher from './LocaleSwitcher';
import ThemeSwitcher from './ThemeSwitcher';

export default function Layout() {
  const navigation = useShellNavigation();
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
    <AppShell
      brandName="CardBot"
      brandSubtitle={t('nav.brandSubtitle')}
      logoSrc="/favicon.svg"
      navLabel="Main navigation"
      navHeading={t('nav.workspace')}
      {...navigation}
      toolbar={
        <>
          <ThemeSwitcher />
          {canSwitchDictionaries && <DictionarySelector />}
          <LocaleSwitcher />
        </>
      }
      banner={
        isAnonymous && (
          <Notice
            tone="info"
            data-testid="guest-banner"
            sideAction={
              <AppButton variant="outline" size="small" to={`/${locale}/login`} data-testid="guest-banner-auth-btn">
                {t('guest.bannerAction')}
              </AppButton>
            }
          >
            {t('guest.bannerText')}
          </Notice>
        )
      }
    >
      <Outlet />
      <CreateDictionaryDialog
        open={hasLoadedDictionaries && createDictionaryOpen}
        onClose={() => setCreateDictionaryOpen(false)}
      />
    </AppShell>
  );
}
