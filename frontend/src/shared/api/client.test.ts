import type { InternalAxiosRequestConfig } from 'axios';
import { beforeEach, describe, expect, it } from 'vitest';
import useStore from '../../store/useStore';
import apiClient from './client';

type ResponseInterceptorManager = {
  handlers: Array<{ rejected: (error: unknown) => Promise<unknown> }>;
};

type RequestInterceptorManager = {
  handlers: Array<{
    fulfilled: (config: InternalAxiosRequestConfig) => Promise<InternalAxiosRequestConfig> | InternalAxiosRequestConfig;
  }>;
};

describe('apiClient interceptor', () => {
  beforeEach(() => {
    useStore.getState().setToken(null);
  });

  it('should not add Authorization header if token is null', async () => {
    const config = { headers: {} } as InternalAxiosRequestConfig;
    const result = await (apiClient.interceptors.request as unknown as RequestInterceptorManager).handlers[0].fulfilled(config);
    expect(result.headers.Authorization).toBeUndefined();
  });

  it('should add Authorization header if token exists', async () => {
    useStore.getState().setToken('fake-jwt-token');
    const config = { headers: {} } as InternalAxiosRequestConfig;
    const result = await (apiClient.interceptors.request as unknown as RequestInterceptorManager).handlers[0].fulfilled(config);
    expect(result.headers.Authorization).toBe('Bearer fake-jwt-token');
  });

  describe('on 401', () => {
    const fail = (url: string) =>
      (apiClient.interceptors.response as unknown as ResponseInterceptorManager).handlers[0]
        .rejected({ response: { status: 401 }, config: { url } })
        .catch(() => undefined);

    it('ends a session whose token the server no longer accepts', async () => {
      useStore.getState().setToken('stale-token');
      await fail('/dictionaries');
      expect(useStore.getState().token).toBeNull();
    });

    it.each(['/auth/login', '/auth/register', '/auth/google'])(
      'keeps the session when %s refuses the credentials, so the form can say why',
      async (url) => {
        useStore.getState().setToken('anonymous-token');
        await fail(url);
        expect(useStore.getState().token).toBe('anonymous-token');
      },
    );
  });
});
