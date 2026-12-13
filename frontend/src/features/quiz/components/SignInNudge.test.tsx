import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import useStore from '../../../store/useStore';
import SignInNudge, { SIGN_IN_NUDGE_AFTER_ANSWERS } from './SignInNudge';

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

const answer = (times: number) =>
  act(() => {
    for (let i = 0; i < times; i++) useStore.getState().recordQuizAnswer();
  });

describe('SignInNudge', () => {
  beforeEach(() => {
    useStore.getState().reset();
    useStore.setState({ profile: { id: 1, username: 'anonymous-1', isAnonymous: true } });
  });

  it('appears only after enough answers', () => {
    renderNudge();
    answer(SIGN_IN_NUDGE_AFTER_ANSWERS - 1);
    expect(screen.queryByTestId('sign-in-nudge')).not.toBeInTheDocument();

    answer(1);
    expect(screen.getByTestId('sign-in-nudge')).toHaveTextContent(`${SIGN_IN_NUDGE_AFTER_ANSWERS} answers already`);
  });

  it('leads to the sign-in page of the same locale', async () => {
    answer(SIGN_IN_NUDGE_AFTER_ANSWERS);
    renderNudge();

    await userEvent.setup().click(screen.getByRole('link', { name: 'Sign in' }));

    expect(screen.getByText('Login page')).toBeInTheDocument();
  });

  it('stays away once dismissed', async () => {
    answer(SIGN_IN_NUDGE_AFTER_ANSWERS);
    renderNudge();

    await userEvent.setup().click(screen.getByRole('button', { name: 'Close' }));
    answer(5);

    expect(screen.queryByTestId('sign-in-nudge')).not.toBeInTheDocument();
    expect(useStore.getState().signInNudgeDismissed).toBe(true);
  });

  it('is never shown to a signed-in user', () => {
    useStore.setState({ profile: { id: 1, username: 'ann', isAnonymous: false } });
    answer(SIGN_IN_NUDGE_AFTER_ANSWERS * 2);
    renderNudge();

    expect(screen.queryByTestId('sign-in-nudge')).not.toBeInTheDocument();
  });
});
