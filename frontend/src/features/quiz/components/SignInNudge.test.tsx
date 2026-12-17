import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import useStore from '../../../store/useStore';
import SignInNudge from './SignInNudge';

function renderNudge() {
  render(
    <MemoryRouter initialEntries={['/de/quiz/1']}>
      <Routes>
        <Route path="/:locale/quiz/:id" element={<SignInNudge />} />
        <Route path="/:locale/login" element={<div>Login page</div>} />
      </Routes>
    </MemoryRouter>
  );
}

const answer = (result: 'SUCCESS' | 'CLOSE_MATCH' | 'INCORRECT', times = 1) =>
  act(() => {
    for (let i = 0; i < times; i++) useStore.getState().recordQuizAnswer(result);
  });

describe('SignInNudge', () => {
  beforeEach(() => {
    useStore.getState().reset();
    useStore.setState({ profile: { id: 1, username: 'anonymous-1', isAnonymous: true } });
  });

  it('appears with the first correct answer, not before', () => {
    renderNudge();
    answer('INCORRECT', 3);
    answer('CLOSE_MATCH');
    expect(screen.queryByTestId('sign-in-nudge')).not.toBeInTheDocument();

    answer('SUCCESS');
    expect(screen.getByTestId('sign-in-nudge')).toHaveTextContent('Sign in to keep');
  });

  it('leads to the sign-in page of the same locale', async () => {
    answer('SUCCESS');
    renderNudge();

    await userEvent.setup().click(screen.getByRole('link', { name: 'Sign in' }));

    expect(screen.getByText('Login page')).toBeInTheDocument();
  });

  it('stays away once dismissed', async () => {
    answer('SUCCESS');
    renderNudge();

    await userEvent.setup().click(screen.getByRole('button', { name: 'Close' }));
    answer('SUCCESS', 5);

    expect(screen.queryByTestId('sign-in-nudge')).not.toBeInTheDocument();
    expect(useStore.getState().signInNudgeDismissed).toBe(true);
  });

  it('is never shown to a signed-in user', () => {
    useStore.setState({ profile: { id: 1, username: 'ann', isAnonymous: false } });
    answer('SUCCESS', 3);
    renderNudge();

    expect(screen.queryByTestId('sign-in-nudge')).not.toBeInTheDocument();
  });
});
