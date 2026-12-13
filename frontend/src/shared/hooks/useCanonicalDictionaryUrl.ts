import { useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import useStore from '../../store/useStore';
import { useActiveDictionaryId } from './useActiveDictionaryId';

/**
 * Keeps a section's address on a dictionary the user actually has: an unknown, foreign or
 * malformed id is replaced (without a history entry) by the active dictionary, or the
 * dashboard when there is none.
 */
export function useCanonicalDictionaryUrl(section: 'dictionary' | 'quiz') {
  const navigate = useNavigate();
  const { locale, dictId } = useParams<{ locale: string; dictId: string }>();
  const dictionariesLoaded = useStore((state) => state.dictionariesLoaded);
  const resolvedId = useActiveDictionaryId();

  useEffect(() => {
    if (!dictionariesLoaded || dictId === undefined || dictId === String(resolvedId)) return;
    navigate(resolvedId === null ? `/${locale}` : `/${locale}/${section}/${resolvedId}`, { replace: true });
  }, [dictId, dictionariesLoaded, locale, navigate, resolvedId, section]);
}
