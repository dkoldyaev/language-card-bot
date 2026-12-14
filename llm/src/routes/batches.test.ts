import request from 'supertest';
import { describe, expect, it } from 'vitest';
import app from '../index';

// Uses the real mock provider: its batches finish at once
describe('/api/v1/batches', () => {
  it('creates a batch and returns results in request order', async () => {
    const created = await request(app)
      .post('/api/v1/batches')
      .send({
        provider: 'mock',
        model: 'mock',
        requests: [
          { prompt: 'Generate a list of exactly 2 unique words', jsonFormat: 'words' },
          { prompt: 'Generate a list of exactly 3 unique words', jsonFormat: 'words' },
        ],
      });
    expect(created.status).toBe(201);

    const status = await request(app).get(`/api/v1/batches/${created.body.id}`).query({ provider: 'mock' });

    expect(status.status).toBe(200);
    expect(status.body.state).toBe('succeeded');
    expect(status.body.results.map((r: { data: { words: string[] } }) => r.data.words.length)).toEqual([2, 3]);
  });

  it('rejects an empty batch', async () => {
    const res = await request(app).post('/api/v1/batches').send({ provider: 'mock', model: 'mock', requests: [] });
    expect(res.status).toBe(400);
  });
});
