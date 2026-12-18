import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { batchLlm } from './llm_batch';

const AnswerSchema = z.strictObject({ text: z.string() });
const llm = { provider: 'mock' as const, model: 'test-model' };

function jsonResponse(body: unknown): Response {
  return { ok: true, json: vi.fn().mockResolvedValue(body) } as unknown as Response;
}

describe('batchLlm', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sends requests asked together as one batch job and answers each from its result', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(jsonResponse({ id: 'job-1' }))
      .mockResolvedValueOnce(jsonResponse({ state: 'running' }))
      .mockResolvedValueOnce(
        jsonResponse({ state: 'succeeded', results: [{ data: { text: 'one' } }, { error: 'blocked' }] })
      );
    const ask = batchLlm('http://llm/api/v1/batches#together', 1);

    const [first, second] = await Promise.allSettled([
      ask(AnswerSchema, 'first prompt', llm),
      ask(AnswerSchema, 'second prompt', llm),
    ]);

    expect(first).toEqual({ status: 'fulfilled', value: { text: 'one' } });
    expect(second.status).toBe('rejected');
    expect((second as PromiseRejectedResult).reason.message).toBe('LLM batch request failed: blocked');
    const [createUrl, createInit] = vi.mocked(fetch).mock.calls[0];
    expect(createUrl).toBe('http://llm/api/v1/batches#together');
    const body = JSON.parse(String((createInit as RequestInit).body));
    expect(body.provider).toBe('mock');
    expect(body.model).toBe('test-model');
    expect(body.requests.map((r: { prompt: string }) => r.prompt)).toEqual(['first prompt', 'second prompt']);
    expect(vi.mocked(fetch).mock.calls[1][0]).toBe('http://llm/api/v1/batches#together/job-1?provider=mock');
  });

  it('fails every request of a job the provider failed', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(jsonResponse({ id: 'job-2' }))
      .mockResolvedValueOnce(jsonResponse({ state: 'failed', error: 'expired' }));
    const ask = batchLlm('http://llm/api/v1/batches#failed', 1);

    await expect(ask(AnswerSchema, 'prompt', llm)).rejects.toThrow('failed: expired');
  });

  it('rejects an answer that does not match the schema', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(jsonResponse({ id: 'job-3' }))
      .mockResolvedValueOnce(jsonResponse({ state: 'succeeded', results: [{ data: { wrong: 1 } }] }));
    const ask = batchLlm('http://llm/api/v1/batches#schema', 1);

    await expect(ask(AnswerSchema, 'prompt', llm)).rejects.toThrow();
  });
});
