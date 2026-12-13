import useStore from '../../store/useStore';

/**
 * What the user may do with dictionaries.
 * Creating a second dictionary is an opt-in feature; switching stays available to anyone
 * who already has more than one, so nobody loses access to existing data.
 */
export function useDictionaryCapabilities(): { canCreateAnother: boolean; canSwitch: boolean } {
  const multipleDictionaries = useStore((state) => state.profile?.features?.multipleDictionaries === true);
  const dictionaryCount = useStore((state) => state.dictionaries.length);

  return {
    canCreateAnother: dictionaryCount === 0 || multipleDictionaries,
    canSwitch: multipleDictionaries || dictionaryCount > 1,
  };
}
