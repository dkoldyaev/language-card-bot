import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../../app';
import { env } from '../../core/env';
import { getWordQuota } from '../limits/quota.service';

vi.mock('../limits/quota.service', () => ({
  getWordQuota: vi.fn(),
  allowAnonymousSession: vi.fn().mockResolvedValue(true),
}));

describe('GET /api/v1/settings/word-quota', () => {
  const token = jwt.sign({ id: 3, username: 'anonymous-3' }, env.JWT_SECRET, { expiresIn: '1h' });

  beforeEach(() => {
    vi.mocked(getWordQuota).mockReset();
  });

  it('requires authentication', async () => {
    const res = await request(app).get('/api/v1/settings/word-quota');
    expect(res.status).toBe(401);
  });

  it('reports the remaining daily words of an anonymous user', async () => {
    vi.mocked(getWordQuota).mockResolvedValue({ limit: 10, remaining: 4 });

    const res = await request(app).get('/api/v1/settings/word-quota').set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ quota: { limit: 10, remaining: 4 } });
    expect(getWordQuota).toHaveBeenCalledWith(3);
  });

  it('reports no limit for a registered user', async () => {
    vi.mocked(getWordQuota).mockResolvedValue(null);

    const res = await request(app).get('/api/v1/settings/word-quota').set('Authorization', `Bearer ${token}`);

    expect(res.body).toEqual({ quota: null });
  });
});
