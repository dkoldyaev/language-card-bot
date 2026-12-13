import { act, renderHook } from '@testing-library/react';
import { AxiosError, AxiosHeaders } from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import apiClient from '../api/client';
import { parseWordLines, useAddWords } from './useAddWords';

vi.mock('../api/client', () => ({ default: { post: vi.fn() } }));
const post = vi.mocked(apiClient.post);

const httpError = (status: number, data: unknown) =>
  new AxiosError('Request failed', String(status), undefined, undefined, {
    status,
    statusText: '',
    data,
    headers: {},
    config: { headers: new AxiosHeaders() },
  });

describe('parseWordLines', () => {
  it('keeps one trimmed word per non-empty line', () => {
    expect(parseWordLines('  apple \n\n banana\n   \ncherry')).toEqual(['apple', 'banana', 'cherry']);
  });
});

describe('useAddWords', () => {
  beforeEach(() => {
    post.mockReset();
  });

  it('adds words to the given dictionary and confirms them', async () => {
    post.mockResolvedValue({ data: { addedCount: 2, duplicateCount: 0, limitedCount: 0 } });
    const { result } = renderHook(() => useAddWords(7));

    let outcome: Awaited<ReturnType<typeof result.current.addWords>> | undefined;
    await act(async () => {
      outcome = await result.current.addWords(['hola', 'adiós']);
    });

    expect(post).toHaveBeenCalledWith('/add_word/batch', { words: ['hola', 'adiós'], dictionaryId: 7 });
    expect(outcome).toEqual({ status: 'added', addedCount: 2, duplicateCount: 0, limitedCount: 0 });
    expect(result.current.feedback).toEqual({
      severity: 'success',
      message: 'Added: 2. The cards will be ready in a moment.',
      suggestSignIn: false,
    });
    expect(result.current.submitting).toBe(false);
  });

  it('names a single added word', async () => {
    post.mockResolvedValue({ data: { addedCount: 1, duplicateCount: 0, limitedCount: 0 } });
    const { result } = renderHook(() => useAddWords(7));

    await act(async () => {
      await result.current.addWords(['hola']);
    });

    expect(result.current.feedback?.message).toBe('"hola" added — its card will be ready in a moment.');
  });

  it('reports duplicates without calling them an error', async () => {
    post.mockResolvedValue({ data: { addedCount: 0, duplicateCount: 2, limitedCount: 0 } });
    const { result } = renderHook(() => useAddWords(7));

    await act(async () => {
      await result.current.addWords(['hola', 'adiós']);
    });

    expect(result.current.feedback).toMatchObject({ severity: 'info', suggestSignIn: false });
  });

  it('offers to sign in when only part of the words fit into the free daily limit', async () => {
    post.mockResolvedValue({ data: { addedCount: 1, duplicateCount: 0, limitedCount: 2 } });
    const { result } = renderHook(() => useAddWords(7));

    await act(async () => {
      await result.current.addWords(['uno', 'dos', 'tres']);
    });

    expect(result.current.feedback).toEqual({
      severity: 'warning',
      message: "Added: 1. 2 did not fit into today's free limit — sign in to add them.",
      suggestSignIn: true,
    });
  });

  it('offers to sign in when the free daily limit is used up', async () => {
    post.mockRejectedValue(httpError(429, { error: 'Daily word limit reached', code: 'WORD_QUOTA_EXCEEDED' }));
    const { result } = renderHook(() => useAddWords(7));

    let outcome: Awaited<ReturnType<typeof result.current.addWords>> | undefined;
    await act(async () => {
      outcome = await result.current.addWords(['hola']);
    });

    expect(outcome).toEqual({ status: 'quota-exceeded' });
    expect(result.current.feedback).toMatchObject({ severity: 'warning', suggestSignIn: true });
  });

  it('shows a plain error for other failures', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    post.mockRejectedValue(httpError(500, { error: 'Internal server error' }));
    const { result } = renderHook(() => useAddWords(7));

    await act(async () => {
      await result.current.addWords(['hola']);
    });

    expect(result.current.feedback).toEqual({
      severity: 'error',
      message: 'Could not add the words. Please try again.',
      suggestSignIn: false,
    });
  });

  it('sends nothing without a dictionary', async () => {
    const { result } = renderHook(() => useAddWords(null));

    await act(async () => {
      await result.current.addWords(['hola']);
    });

    expect(post).not.toHaveBeenCalled();
  });
});
