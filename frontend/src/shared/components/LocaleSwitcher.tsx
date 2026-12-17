import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from '../i18n';
import type { SupportedLocale } from '../i18n/types';
import { AppMenu } from '../ui';

/** The interface language, as a flag and a code; picking one keeps the current page. */
export default function LocaleSwitcher() {
  const { locale, setLocale, locales, currentLocaleInfo } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();

  const select = (code: SupportedLocale) => {
    const prefix = new RegExp(`^/${locale}(?=/|$)`);
    if (prefix.test(location.pathname)) {
      navigate(`${location.pathname.replace(prefix, `/${code}`)}${location.search}${location.hash}`);
    } else {
      setLocale(code);
    }
  };

  return (
    <AppMenu
      label={
        <>
          <span aria-hidden>{currentLocaleInfo.flag}</span>
          {currentLocaleInfo.code.toUpperCase()}
        </>
      }
      aria-label={`Change language (${currentLocaleInfo.code.toUpperCase()})`}
      buttonTestId="locale-switcher-button"
      menuTestId="locale-menu-paper"
      items={locales.map((item) => ({
        key: item.code,
        label: item.nativeLabel,
        leading: <span aria-hidden>{item.flag}</span>,
        selected: item.code === locale,
        onSelect: () => select(item.code),
        'data-testid': `locale-option-${item.code}`,
      }))}
    />
  );
}
