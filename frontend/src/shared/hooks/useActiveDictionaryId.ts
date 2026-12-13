import { useMatch } from 'react-router-dom';
import useStore from '../../store/useStore';

export function useActiveDictionaryId(): number | null {
  const dictMatch = useMatch('/:locale/dictionary/:dictId/*');
  const quizMatch = useMatch('/:locale/quiz/:dictId/*');
  const storeActiveId = useStore((state) => state.activeDictionaryId);
  const profile = useStore((state) => state.profile);
  const dictionaries = useStore((state) => state.dictionaries);
  const dictionariesLoaded = useStore((state) => state.dictionariesLoaded);
  
  const match = dictMatch || quizMatch;
  if (match?.params.dictId && match.params.dictId !== 'new') {
    const id = parseInt(match.params.dictId, 10);
    // Until the list is fetched the cache may simply not know a new dictionary yet; after that, an
    // id from the address that is not the user's falls back to the active dictionary.
    if (!Number.isNaN(id) && (!dictionariesLoaded || dictionaries.some((d) => d.id === id))) return id;
  }
  
  // Once the list is known, never return an id the user does not own (e.g. left over from an earlier session).
  const owned = (id: number | null | undefined) => !!id && (dictionaries.length === 0 || dictionaries.some((d) => d.id === id));
  if (owned(storeActiveId)) return storeActiveId ?? null;
  if (owned(profile?.active_dictionary_id)) return profile?.active_dictionary_id ?? null;
  return dictionaries.find((d) => d.isActive)?.id ?? dictionaries[0]?.id ?? null;
}
