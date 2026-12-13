import { act, render, screen } from '@testing-library/react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import useStore, { type DictionaryItem } from '../../store/useStore';
import { useCanonicalDictionaryUrl } from './useCanonicalDictionaryUrl';

function DictionaryRoute() {
  useCanonicalDictionaryUrl('dictionary');
  return <p data-testid="router-path">{useLocation().pathname}</p>;
}

function renderAt(path: string) {
  window.history.pushState({}, '', path);
  render(
    <BrowserRouter>
      <Routes>
        <Route path="/:locale/dictionary/:dictId" element={<DictionaryRoute />} />
        <Route path="/:locale" element={<p data-testid="router-path">dashboard</p>} />
      </Routes>
    </BrowserRouter>,
  );
}

const dictionary = (id: number): DictionaryItem => ({
  id,
  name: `Deck ${id}`,
  targetLanguage: 'es',
  baseLanguage: 'en',
  wordCount: 0,
  isActive: true,
});

describe('useCanonicalDictionaryUrl', () => {
  beforeEach(() => {
    useStore.setState({ dictionaries: [dictionary(1)], activeDictionaryId: 1, dictionariesLoaded: true });
  });

  it('replaces an id the learner does not have with the active dictionary', async () => {
    renderAt('/en/dictionary/99');

    expect(await screen.findByText('/en/dictionary/1')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/en/dictionary/1');
  });

  it('does not pull the learner back while the router is still moving to another page', async () => {
    renderAt('/en/dictionary/1');
    expect(screen.getByText('/en/dictionary/1')).toBeInTheDocument();

    // The address already changed, but the router has not rendered the next page yet: it does that
    // in a transition, while the next page's code loads. Meanwhile the dictionaries change.
    window.history.replaceState(window.history.state, '', '/en');
    act(() => {
      useStore.setState({ dictionaries: [dictionary(2)], activeDictionaryId: 2 });
    });

    expect(window.location.pathname).toBe('/en');
  });
});
