import { useEffect } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import useStore from '../../store/useStore';
import { useActiveDictionaryId } from './useActiveDictionaryId';

/**
 * Keeps a section's address on a dictionary the user actually has: an unknown, foreign or
 * malformed id is replaced (without a history entry) by the active dictionary, or the
 * dashboard when there is none.
 *
 * The router applies a navigation in a transition, so a page stays mounted with its old address
 * while the next (lazy) page loads. The browser address has already moved on by then, and the
 * page must not pull the user back.
 */
export function useCanonicalDictionaryUrl(section: 'dictionary' | 'quiz') {
  const navigate = useNavigate();
  const { locale, dictId } = useParams<{ locale: string; dictId: string }>();
  const { pathname } = useLocation();
  const dictionariesLoaded = useStore((state) => state.dictionariesLoaded);
  const resolvedId = useActiveDictionaryId();

  useEffect(() => {
    if (!dictionariesLoaded || dictId === undefined || dictId === String(resolvedId)) return;
    if (window.location.pathname !== pathname) return;
    navigate(resolvedId === null ? `/${locale}` : `/${locale}/${section}/${resolvedId}`, { replace: true });
  }, [dictId, dictionariesLoaded, locale, navigate, pathname, resolvedId, section]);
}
