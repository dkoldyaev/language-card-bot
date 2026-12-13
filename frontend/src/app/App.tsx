import type React from 'react';
import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { useMercure } from '../shared/api/useMercure';
import AppStartError from '../shared/components/AppStartError';
import Layout from '../shared/components/Layout';
import LegacyDataRecovery from '../shared/components/LegacyDataRecovery';
import LocaleGuard from '../shared/components/LocaleGuard';
import NavigationTracker from '../shared/components/NavigationTracker';
import { useAnonymousSession } from '../shared/hooks/useAnonymousSession';
import { type DictionarySection, useSectionPath } from '../shared/hooks/useSectionPath';
import { detectBrowserLanguage, isSupportedLocale, useTranslation } from '../shared/i18n/I18nContext';
import { getCookie } from '../shared/lib/cookie';
import useStore from '../store/useStore';

const Auth = lazy(() => import('../features/auth/pages/AuthPage'));
const Dashboard = lazy(() => import('../features/dashboard/pages/DashboardPage'));
const Dictionary = lazy(() => import('../features/dictionary/pages/DictionaryPage'));
const EditDictionary = lazy(() => import('../features/dictionary/pages/EditDictionaryPage'));
const Presets = lazy(() => import('../features/presets/pages/PresetsPage'));
const Quiz = lazy(() => import('../features/quiz/pages/QuizPage'));

function DashboardRedirect() {
  const { locale: routeLocale } = useParams<{ locale: string }>();
  const { locale: contextLocale } = useTranslation();
  const locale = routeLocale ?? contextLocale;
  return <Navigate to={`/${locale}`} replace />;
}

function AdminRoute({ children }: { children: React.ReactNode }) {
  const token = useStore((state) => state.token);
  const profile = useStore((state) => state.profile);
  const isAdmin = Boolean(profile?.isAdmin || profile?.is_admin);

  if (!token || !isAdmin) {
    return <DashboardRedirect />;
  }
  return <>{children}</>;
}

/** `/:locale/quiz` and `/:locale/dictionary` without an id open the active dictionary. */
function SectionRedirect({ section }: { section: DictionarySection }) {
  const sectionPath = useSectionPath();
  return <Navigate to={sectionPath(section)} replace />;
}

function RootRedirect() {
  const cookieLocale = getCookie('locale');
  const fallback = isSupportedLocale(cookieLocale) ? cookieLocale : detectBrowserLanguage();
  const location = useLocation();
  const newPath = `/${fallback}${location.pathname === '/' ? '' : location.pathname}${location.search}${location.hash}`;
  return <Navigate to={newPath} replace />;
}

function AppHooks() {
  useMercure();
  return null;
}

function App() {
  const anonymousSession = useAnonymousSession();

  return (
    <BrowserRouter>
      {anonymousSession.state === 'recover-legacy-data' ? (
        <LegacyDataRecovery
          createAnonymousSession={anonymousSession.createAnonymousSession}
          completeLegacyRecovery={anonymousSession.completeLegacyRecovery}
        />
      ) : anonymousSession.state === 'ready' ? (
        <>
      <AppHooks />
      <NavigationTracker />
      <Suspense fallback={null}>
        <Routes>
          <Route path="/" element={<RootRedirect />} />
          <Route path="/login" element={<RootRedirect />} />
          <Route path="/register" element={<RootRedirect />} />
          
          <Route path="/:locale" element={<LocaleGuard />}>
            <Route path="login" element={<Auth />} />
            <Route path="register" element={<Auth />} />
            <Route element={<Layout />}>
              <Route index element={<Dashboard />} />
              <Route path="settings" element={<DashboardRedirect />} />

              <Route path="dictionary">
                <Route index element={<SectionRedirect section="dictionary" />} />
                <Route path="new" element={<DashboardRedirect />} />
                <Route path=":dictId" element={<Dictionary />} />
                <Route path=":dictId/edit" element={<EditDictionary />} />
              </Route>

              <Route path="quiz">
                <Route index element={<SectionRedirect section="quiz" />} />
                <Route path=":dictId" element={<Quiz />} />
              </Route>
              <Route
                path="presets"
                element={<AdminRoute><Presets /></AdminRoute>}
              />
              <Route path="*" element={<DashboardRedirect />} />
            </Route>
          </Route>
        </Routes>
      </Suspense>
        </>
      ) : anonymousSession.state === 'error' ? (
        <AppStartError onRetry={anonymousSession.retry} />
      ) : null}
    </BrowserRouter>
  );
}

export default App;
