import AutoAwesomeRoundedIcon from '@mui/icons-material/AutoAwesomeRounded';
import HomeRoundedIcon from '@mui/icons-material/HomeRounded';
import LoginRoundedIcon from '@mui/icons-material/LoginRounded';
import LogoutRoundedIcon from '@mui/icons-material/LogoutRounded';
import MenuBookRoundedIcon from '@mui/icons-material/MenuBookRounded';
import SchoolRoundedIcon from '@mui/icons-material/SchoolRounded';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import useStore from '../../store/useStore';
import { useTranslation } from '../i18n/I18nContext';
import type { AppShellProps, ShellNavItem } from '../ui';
import { useActiveDictionaryId } from './useActiveDictionaryId';

/** The app's main links, its footer (sign in / sign out) and who is signed in, for the AppShell. */
export function useShellNavigation(): Pick<AppShellProps, 'items' | 'footerItems' | 'account'> {
  const { t } = useTranslation();
  const token = useStore((state) => state.token);
  const profile = useStore((state) => state.profile);
  const isAnonymous = profile?.isAnonymous === true;
  const hasWords = useStore((state) => state.dictionary.length > 0);
  const dictionaries = useStore((state) => state.dictionaries);
  const reset = useStore((state) => state.reset);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { locale } = useParams();
  if (!locale) {
    throw new Error('Locale is required for the app navigation');
  }

  const activeDictionaryId = useActiveDictionaryId();
  const targetDictId = activeDictionaryId ?? dictionaries[0]?.id;
  // No address until the learner's dictionary is known: it is still loading or being created.
  const dictionaryPath = targetDictId ? `/${locale}/dictionary/${targetDictId}` : undefined;
  const quizPath = targetDictId ? `/${locale}/quiz/${targetDictId}` : undefined;

  const link = (key: string, to: string | undefined, label: string, icon: React.ReactNode): ShellNavItem => ({
    key,
    to,
    label,
    icon,
    active: to !== undefined && pathname === to,
    disabled: to === undefined,
  });

  const items: ShellNavItem[] = [
    link('dashboard', `/${locale}`, t('nav.dashboard'), <HomeRoundedIcon />),
    link('dictionary', dictionaryPath, t('nav.dictionary'), <MenuBookRoundedIcon />),
    {
      ...link('quiz', quizPath, t('nav.quiz'), <SchoolRoundedIcon />),
      disabled: quizPath === undefined || !hasWords,
      disabledHint: t('nav.quizLockedTooltip'),
      'data-testid': 'nav-quiz',
    },
  ];
  if (token && (profile?.isAdmin || profile?.is_admin)) {
    items.push(link('presets', `/${locale}/presets`, t('nav.presets'), <AutoAwesomeRoundedIcon />));
  }

  const footerItems: ShellNavItem[] = isAnonymous
    ? [
        {
          key: 'login',
          to: `/${locale}/login`,
          label: t('auth.submitLogin'),
          icon: <LoginRoundedIcon />,
          emphasized: true,
          'data-testid': 'sidebar-login-btn',
        },
      ]
    : [
        {
          key: 'logout',
          label: t('nav.signOut'),
          icon: <LogoutRoundedIcon />,
          onSelect: () => {
            reset();
            navigate(`/${locale}`);
          },
        },
      ];

  const account = isAnonymous
    ? { badge: t('guest.badge') }
    : profile
      ? { caption: t('nav.learningAs'), name: profile.username }
      : undefined;

  return { items, footerItems, account };
}
