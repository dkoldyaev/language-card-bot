import { beforeEach, describe, expect, it, vi } from 'vitest';

const { jobsCreate, jobsGet } = vi.hoisted(() => ({ jobsCreate: vi.fn(), jobsGet: vi.fn() }));

vi.mock('@mistralai/mistralai', () => ({
  // biome-ignore lint/complexity/useArrowFunction: the SDK class is called with `new`
  Mistral: vi.fn().mockImplementation(function () {
    return { batch: { jobs: { create: jobsCreate, get: jobsGet } } };
  }),
}));

vi.mock('../core/env', () => ({ env: { MISTRAL_API_KEY: 'test-key' } }));

import { MistralProvider } from './MistralProvider';

const completion = (content: string, finish_reason = 'stop') => ({
  status_code: 200,
  body: { choices: [{ finish_reason, message: { content } }] },
});

describe('MistralProvider batch', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('submits inline chat completion requests in JSON mode', async () => {
    jobsCreate.mockResolvedValue({ id: 'job-1' });

    const id = await new MistralProvider().createBatch('mistral-small-latest', [{ prompt: 'p', jsonFormat: 'x' }]);

    expect(id).toBe('job-1|mistral-small-latest');
    expect(jobsCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'mistral-small-latest',
        endpoint: '/v1/chat/completions',
        requests: [
          expect.objectContaining({ customId: '0', body: expect.objectContaining({ response_format: { type: 'json_object' } }) }),
        ],
      })
    );
  });

  it('maps outputs back to request order and flags cut-off ones', async () => {
    jobsGet.mockResolvedValue({
      status: 'SUCCESS',
      totalRequests: 3,
      errors: [],
      outputs: [
        { custom_id: '1', response: completion('{"n":2}') },
        { custom_id: '0', response: completion('{"n":1}') },
        { custom_id: '2', response: completion('{"n":', 'length') },
      ],
    });

    const status = await new MistralProvider().getBatch('job-1|mistral-small-latest');

    expect(jobsGet).toHaveBeenCalledWith({ jobId: 'job-1', inline: true });
    expect(status).toMatchObject({
      state: 'succeeded',
      results: [{ data: { n: 1 } }, { data: { n: 2 } }, { error: expect.stringContaining('cut off') }],
    });
  });

  it('reports running and failed jobs', async () => {
    jobsGet.mockResolvedValueOnce({ status: 'RUNNING', errors: [] });
    await expect(new MistralProvider().getBatch('job-1|m')).resolves.toEqual({ state: 'running' });

    jobsGet.mockResolvedValueOnce({ status: 'TIMEOUT_EXCEEDED', errors: [{ message: 'too slow' }] });
    await expect(new MistralProvider().getBatch('job-1|m')).resolves.toMatchObject({
      state: 'failed',
      error: expect.stringContaining('too slow'),
    });
  });
});
