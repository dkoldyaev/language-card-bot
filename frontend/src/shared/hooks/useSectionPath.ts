import { useParams } from 'react-router-dom';
import { useTranslation } from '../i18n/I18nContext';
import { useActiveDictionaryId } from './useActiveDictionaryId';

export type DictionarySection = 'dictionary' | 'quiz';

/**
 * Builds a locale-aware URL for a dictionary-scoped section.
 * Without an active dictionary there is nothing to open, so it points to the dashboard.
 */
export function useSectionPath(): (section: DictionarySection) => string {
  // The URL is the source of truth: the i18n context catches up with it one render later.
  const { locale: routeLocale } = useParams<{ locale: string }>();
  const { locale: contextLocale } = useTranslation();
  const locale = routeLocale ?? contextLocale;
  const activeDictionaryId = useActiveDictionaryId();

  return (section) => (activeDictionaryId ? `/${locale}/${section}/${activeDictionaryId}` : `/${locale}`);
}
