import type { PrismaClient } from '@prisma/client';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type mockDeep, mockReset } from 'vitest-mock-extended';
import app from '../../app';
import { env } from '../../core/env';
import { prisma } from '../../prisma';
import { publishEvent } from '../event_bus/event_bus.service';

vi.mock('../../prisma');
vi.mock('../event_bus/event_bus.service', () => ({
  publishEvent: vi.fn()
}));

const prismaMock = prisma as unknown as ReturnType<typeof mockDeep<PrismaClient>>;

describe('State Endpoint', () => {
  const JWT_SECRET = env.JWT_SECRET;
  const MERCURE_URL = 'http://localhost:9090/.well-known/mercure';

  beforeEach(async () => {
    process.env.MERCURE_URL = MERCURE_URL;
    process.env.MERCURE_JWT = 'test_mercure_jwt';
    process.env.JWT_SECRET = JWT_SECRET;

    vi.mocked(publishEvent).mockResolvedValue();

    mockReset(prismaMock);
    // No feature flag rows: every opt-in feature is off unless a test turns it on.
    prismaMock.userFeatureFlag.findMany.mockResolvedValue([]);
  });

  afterEach(async () => {
    vi.clearAllMocks();
  });

  it('should return 401 if no token provided', async () => {
    const res = await request(app).post('/api/v1/state/sync');
    expect(res.status).toBe(401);
  });

  it('should sync state to Mercure and return 200', async () => {
    const userId = 20;
    const username = 'test_sync_user';
    const token = jwt.sign({ id: userId, username }, JWT_SECRET, { expiresIn: '1h' });

    prismaMock.userState.findUnique.mockResolvedValue({
      id: 1,
      userId,
      activeDictionaryId: null,
      currentWordId: null,
      showVariants: false,
      showDefinitionTranslation: false,
      currentDefinitionId: null
    });

    const res = await request(app)
      .post('/api/v1/state/sync')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.message).toBe('State synced to Mercure');
    expect(res.body.state.currentWordId).toBe(null);

    expect(prismaMock.userState.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId }
      })
    );

    // Verify event bus push
    expect(publishEvent).toHaveBeenCalledTimes(1);
    expect(publishEvent).toHaveBeenCalledWith(username, expect.objectContaining({
      type: 'state_sync',
      currentWordId: null,
      showVariants: false,
      showDefinitionTranslation: false,
      currentDefinitionId: null
    }));
  });
});
