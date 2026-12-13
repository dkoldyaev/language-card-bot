export function hasLegacyLocalData(): boolean {
  try {
    const raw = localStorage.getItem('english-card-bot-storage');
    if (!raw) return false;
    const state = JSON.parse(raw)?.state;
    if (!state) return false;

    return (Array.isArray(state.dictionaries) && state.dictionaries.length > 0)
      || (Array.isArray(state.dictionary) && state.dictionary.length > 0)
      || (Array.isArray(state.guestQuizAttempts) && state.guestQuizAttempts.length > 0)
      || (state.guestDictionaryWords && Object.keys(state.guestDictionaryWords).length > 0);
  } catch {
    return false;
  }
}
