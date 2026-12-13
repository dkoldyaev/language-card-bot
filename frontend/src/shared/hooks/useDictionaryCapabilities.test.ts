import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import useStore, { type DictionaryItem } from '../../store/useStore';
import { useDictionaryCapabilities } from './useDictionaryCapabilities';

const deck = (id: number): DictionaryItem => ({
  id, name: `Deck ${id}`, targetLanguage: 'en', baseLanguage: 'ru', wordCount: 0, isActive: id === 1,
});

function setUser(multipleDictionaries: boolean, dictionaries: DictionaryItem[]) {
  useStore.setState({
    profile: { id: 1, username: 'u', features: { multipleDictionaries, cardImages: false } },
    dictionaries,
  });
}

describe('useDictionaryCapabilities', () => {
  beforeEach(() => {
    useStore.getState().reset();
  });

  it('lets anyone create the first dictionary', () => {
    setUser(false, []);
    expect(renderHook(() => useDictionaryCapabilities()).result.current).toEqual({ canCreateAnother: true, canSwitch: false });
  });

  it('does not offer a second dictionary without the feature', () => {
    setUser(false, [deck(1)]);
    expect(renderHook(() => useDictionaryCapabilities()).result.current).toEqual({ canCreateAnother: false, canSwitch: false });
  });

  it('keeps switching for users who already own several dictionaries', () => {
    setUser(false, [deck(1), deck(2)]);
    expect(renderHook(() => useDictionaryCapabilities()).result.current).toEqual({ canCreateAnother: false, canSwitch: true });
  });

  it('allows creating and switching with the feature', () => {
    setUser(true, [deck(1)]);
    expect(renderHook(() => useDictionaryCapabilities()).result.current).toEqual({ canCreateAnother: true, canSwitch: true });
  });
});
