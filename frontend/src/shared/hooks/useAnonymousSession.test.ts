import { act, renderHook, waitFor } from '@testing-library/react';
import { AxiosError, AxiosHeaders } from 'axios';
import { createElement, type ReactNode, StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import useStore from '../../store/useStore';
import apiClient from '../api/client';
import { useAnonymousSession } from './useAnonymousSession';

const unauthorized = () =>
  new AxiosError('Unauthorized', '401', undefined, undefined, {
    status: 401,
    statusText: 'Unauthorized',
    data: {},
    headers: {},
    config: { headers: new AxiosHeaders() },
  });

const anonymousUser = { id: 9, username: 'anonymous-9', isAnonymous: true };

describe('useAnonymousSession', () => {
  let post: ReturnType<typeof vi.spyOn>;
  let get: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    useStore.getState().reset();
    post = vi.spyOn(apiClient, 'post');
    get = vi.spyOn(apiClient, 'get');
  });

  it('renews a stored session instead of creating a new user', async () => {
    useStore.setState({ token: 'old-token' });
    post.mockResolvedValue({ data: { token: 'renewed-token', mercureToken: 'renewed-mercure' } });
    get.mockResolvedValue({ data: { user: anonymousUser } });

    const { result } = renderHook(() => useAnonymousSession());

    await waitFor(() => expect(result.current.state).toBe('ready'));
    expect(post).toHaveBeenCalledWith('/auth/refresh');
    expect(post).not.toHaveBeenCalledWith('/auth/anonymous');
    expect(useStore.getState()).toMatchObject({ token: 'renewed-token', mercureToken: 'renewed-mercure', profile: anonymousUser });
  });

  it('starts a fresh anonymous session when the stored one is no longer valid', async () => {
    useStore.setState({ token: 'expired-token' });
    post.mockImplementation(async (url: string) => {
      if (url === '/auth/refresh') throw unauthorized();
      return { data: { token: 'new-token', mercureToken: 'new-mercure', user: anonymousUser } };
    });

    const { result } = renderHook(() => useAnonymousSession());

    await waitFor(() => expect(result.current.state).toBe('ready'));
    expect(post).toHaveBeenCalledWith('/auth/anonymous');
    expect(useStore.getState().token).toBe('new-token');
  });

  it('reports an error instead of discarding the session when the server is unreachable, and retries', async () => {
    useStore.setState({ token: 'kept-token' });
    post.mockRejectedValueOnce(new Error('Network Error'));

    const { result } = renderHook(() => useAnonymousSession());

    await waitFor(() => expect(result.current.state).toBe('error'));
    expect(useStore.getState().token).toBe('kept-token');
    expect(post).not.toHaveBeenCalledWith('/auth/anonymous');

    post.mockResolvedValue({ data: { token: 'renewed-token', mercureToken: 'm' } });
    get.mockResolvedValue({ data: { user: anonymousUser } });
    act(() => result.current.retry());

    await waitFor(() => expect(result.current.state).toBe('ready'));
    expect(useStore.getState().token).toBe('renewed-token');
  });

  it('creates exactly one anonymous user even when StrictMode runs effects twice', async () => {
    post.mockResolvedValue({ data: { token: 't', mercureToken: 'm', user: anonymousUser } });
    const wrapper = ({ children }: { children: ReactNode }) => createElement(StrictMode, null, children);

    const { result } = renderHook(() => useAnonymousSession(), { wrapper });

    await waitFor(() => expect(result.current.state).toBe('ready'));
    expect(post.mock.calls.filter(([url]: unknown[]) => url === '/auth/anonymous')).toHaveLength(1);
  });

  it('replaces a session that ends (sign-out or expiry) with a fresh anonymous one', async () => {
    let issued = 0;
    post.mockImplementation(async () => {
      issued += 1;
      return { data: { token: `token-${issued}`, mercureToken: 'm', user: { ...anonymousUser, id: issued } } };
    });
    const { result } = renderHook(() => useAnonymousSession());
    await waitFor(() => expect(useStore.getState().token).toBe('token-1'));

    act(() => useStore.getState().reset());

    await waitFor(() => expect(useStore.getState().token).toBe('token-2'));
    expect(result.current.state).toBe('ready');
    expect(post.mock.calls.filter(([url]: unknown[]) => url === '/auth/anonymous')).toHaveLength(2);
  });
});
