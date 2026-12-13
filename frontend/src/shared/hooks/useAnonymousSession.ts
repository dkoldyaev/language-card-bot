import { isAxiosError } from 'axios';
import { useCallback, useEffect, useRef, useState } from 'react';
import { migrateLegacyData } from '../../features/auth/api/migrateLegacyData';
import useStore from '../../store/useStore';
import apiClient from '../api/client';
import { hasLegacyLocalData } from '../lib/storage';

export type AnonymousSessionState = 'loading' | 'migrating-legacy-data' | 'ready' | 'recover-legacy-data' | 'error';

const isUnauthorized = (error: unknown) => isAxiosError(error) && error.response?.status === 401;

export function useAnonymousSession(): {
  state: AnonymousSessionState;
  createAnonymousSession: () => Promise<void>;
  completeLegacyRecovery: () => void;
  retry: () => void;
} {
  const setToken = useStore((state) => state.setToken);
  const setMercureToken = useStore((state) => state.setMercureToken);
  const setProfile = useStore((state) => state.setProfile);
  const [state, setState] = useState<AnonymousSessionState>('loading');
  const [attempt, setAttempt] = useState(0);
  // One bootstrap per attempt: StrictMode re-runs effects, and a second run would create a second anonymous user.
  const startedAttempt = useRef(-1);

  const createAnonymousSession = useCallback(async () => {
    const response = await apiClient.post('/auth/anonymous');
    const { token: anonymousToken, mercureToken, user } = response.data;
    setToken(anonymousToken);
    setMercureToken(mercureToken);
    setProfile(user);
  }, [setMercureToken, setProfile, setToken]);

  /** Renews the stored session so it only expires after a long absence. Returns false if it is gone. */
  const resumeSession = useCallback(async (): Promise<boolean> => {
    try {
      const refreshed = await apiClient.post('/auth/refresh');
      setToken(refreshed.data.token);
      setMercureToken(refreshed.data.mercureToken);
      const me = await apiClient.get('/auth/me');
      setProfile(me.data.user);
      return true;
    } catch (error) {
      if (isUnauthorized(error)) return false;
      throw error;
    }
  }, [setMercureToken, setProfile, setToken]);

  const completeLegacyRecovery = useCallback(() => setState('ready'), []);
  const retry = useCallback(() => {
    setState('loading');
    setAttempt((value) => value + 1);
  }, []);

  // Bumping `attempt` (retry) runs the bootstrap again after a failure.
  useEffect(() => {
    if (startedAttempt.current === attempt) return;
    startedAttempt.current = attempt;

    const initialize = async () => {
      try {
        // The token is read once per bootstrap; reacting to later token changes would loop.
        if (useStore.getState().token && (await resumeSession())) {
          setState('ready');
          return;
        }

        if (hasLegacyLocalData()) {
          setState('migrating-legacy-data');
          try {
            await createAnonymousSession();
            await migrateLegacyData();
            setState('ready');
          } catch (error) {
            console.error('Automatic legacy data migration failed:', error);
            setState('recover-legacy-data');
          }
          return;
        }

        // A new identity starts clean: nothing cached for a previous user may leak into it.
        useStore.getState().reset();
        await createAnonymousSession();
        setState('ready');
      } catch (error) {
        console.error('Failed to start the session:', error);
        setState('error');
      }
    };
    void initialize();
  }, [attempt, createAnonymousSession, resumeSession]);

  // Signing out or an expired session clears the token; the app must never run without one,
  // so a fresh anonymous session takes its place.
  // Only the loss of a token counts, so a session that never got one cannot loop.
  const hasToken = useStore((store) => Boolean(store.token));
  const hadToken = useRef(hasToken);
  useEffect(() => {
    const lost = hadToken.current && !hasToken;
    hadToken.current = hasToken;
    if (lost && state === 'ready') retry();
  }, [hasToken, retry, state]);

  return { state, createAnonymousSession, completeLegacyRecovery, retry };
}
