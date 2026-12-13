import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockVerifyIdToken } = vi.hoisted(() => {
  return { mockVerifyIdToken: vi.fn() };
});

vi.mock('google-auth-library', () => {
  return {
    OAuth2Client: class {
      verifyIdToken = mockVerifyIdToken;
    }
  };
});

vi.mock('../../core/env', () => ({
  env: {
    DATABASE_URL: 'postgresql://test@localhost:5432/test',
    JWT_SECRET: 'test-secret-key',
    PORT: '3001',
    MERCURE_URL: 'http://localhost:9090/.well-known/mercure',
    MERCURE_JWT: 'test_jwt',
    MERCURE_JWT_KEY: 'test_key',
    TRANSLATOR_API_URL: 'http://localhost:3002/api/v1/translate',
    DEFINER_API_URL: 'http://localhost:3003/api/v1/define',
    DEFINER_APP_TYPE: 'freedictionary',
    TRANSLATOR_APP_TYPE: 'laratranslate',
    BASE_DOMAIN: 'http://localhost',
    REDIS_URL: 'redis://localhost:6379',
    CORS_ORIGIN: 'http://localhost:5173',
    GOOGLE_CLIENT_ID: 'mock_google_client_id',
    ENABLE_TEST_AUTH: 'true',
    SUPPORTED_LANGUAGES: 'en,ru,es,de,fr,it,pt,zh,ja,tr,uk',
  }
}));

import { type Account, Prisma, type PrismaClient, type User, UserFeature, type UserFeatureFlag } from '@prisma/client';
import { type mockDeep, mockReset } from 'vitest-mock-extended';
import app from '../../app';
import { env } from '../../core/env';
import { prisma } from '../../prisma';
import { allowAnonymousSession } from '../limits/quota.service';

vi.mock('../../prisma');
vi.mock('../limits/quota.service', () => ({
  allowAnonymousSession: vi.fn().mockResolvedValue(true),
}));

const prismaMock = prisma as unknown as ReturnType<typeof mockDeep<PrismaClient>>;

describe('Auth Endpoints', () => {
  const JWT_SECRET = env.JWT_SECRET;

  beforeEach(() => {
    mockReset(prismaMock);
    // No feature flag rows: every opt-in feature is off unless a test turns it on.
    prismaMock.userFeatureFlag.findMany.mockResolvedValue([]);
    mockVerifyIdToken.mockReset();
  });

  describe('Anonymous session', () => {
    it('creates a regular authenticated session for an anonymous user', async () => {
      prismaMock.user.create.mockResolvedValue({
        id: 7,
        email: 'anonymous-id@anonymous.local',
        name: 'Anonymous learner',
        picture: null,
        isAdmin: false,
        createdAt: new Date(),
      } as User);

      const res = await request(app).post('/api/v1/auth/anonymous');

      expect(res.status).toBe(201);
      expect(res.body.user).toMatchObject({ id: 7, isAnonymous: true });
      expect(jwt.verify(res.body.token, JWT_SECRET)).toMatchObject({ id: 7 });
      expect(prismaMock.user.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({
          accounts: expect.objectContaining({
            create: expect.objectContaining({ provider: 'anonymous' }),
          }),
        }),
      }));
    });

    it('refuses new anonymous sessions once the network exceeds its hourly limit', async () => {
      vi.mocked(allowAnonymousSession).mockResolvedValueOnce(false);

      const res = await request(app).post('/api/v1/auth/anonymous');

      expect(res.status).toBe(429);
      expect(prismaMock.user.create).not.toHaveBeenCalled();
    });

    it('gives anonymous users a year-long token because it is their only credential', async () => {
      prismaMock.user.create.mockResolvedValue({ id: 7, email: 'a@anonymous.local' } as User);

      const res = await request(app).post('/api/v1/auth/anonymous');

      const { iat, exp } = jwt.decode(res.body.token) as { iat: number; exp: number };
      expect(exp - iat).toBe(365 * 24 * 60 * 60);
    });
  });

  describe('POST /refresh', () => {
    const DAY = 24 * 60 * 60;
    const userWith = (provider: string) =>
      ({ id: 7, email: 'u@example.com', accounts: [{ provider }] }) as unknown as User & { accounts: Account[] };

    it('rejects a request without a token', async () => {
      const res = await request(app).post('/api/v1/auth/refresh');
      expect(res.status).toBe(401);
    });

    it.each([
      ['anonymous', 365],
      ['google', 30],
    ])('renews a %s session for %i days and records the visit', async (provider, days) => {
      const token = jwt.sign({ id: 7, email: 'u@example.com', username: 'u7' }, JWT_SECRET, { expiresIn: '1h' });
      prismaMock.user.update.mockResolvedValue(userWith(provider));

      const res = await request(app).post('/api/v1/auth/refresh').set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      const claims = jwt.verify(res.body.token, JWT_SECRET) as { id: number; username: string; iat: number; exp: number };
      expect(claims).toMatchObject({ id: 7, username: 'u7' });
      expect(claims.exp - claims.iat).toBe(days * DAY);
      expect(res.body.mercureToken).toEqual(expect.any(String));
      expect(prismaMock.user.update).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: 7 },
        data: { lastSeenAt: expect.any(Date) },
      }));
    });

    it('answers 401 when the user behind a valid token was deleted', async () => {
      const token = jwt.sign({ id: 7, email: 'u@example.com', username: 'u7' }, JWT_SECRET, { expiresIn: '1h' });
      prismaMock.user.update.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('Record not found', { code: 'P2025', clientVersion: 'test' })
      );

      const res = await request(app).post('/api/v1/auth/refresh').set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(401);
    });
  });

  describe('Google OAuth', () => {
    it('should register a new user via Google successfully', async () => {
      mockVerifyIdToken.mockResolvedValue({
        getPayload: () => ({
          email: 'test@example.com',
          name: 'Test User',
          picture: 'http://example.com/pic.jpg',
          sub: 'google_123',
        }),
      });

      prismaMock.account.findUnique.mockResolvedValue(null);
      prismaMock.user.findUnique.mockResolvedValue(null);
      
      prismaMock.user.create.mockResolvedValue({
        id: 1,
        email: 'test@example.com',
        name: 'Test User',
        picture: 'http://example.com/pic.jpg',
        createdAt: new Date(),
      } as User);

      const res = await request(app)
        .post('/api/v1/auth/google')
        .send({ credential: 'mock_google_token' });

      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('token');
      expect(res.body.user).toHaveProperty('email', 'test@example.com');
      expect(res.body.user).toHaveProperty('id', 1);
      expect(res.body.user).toHaveProperty('isNewUser', true);

      expect(prismaMock.user.create).toHaveBeenCalled();
    });

    it('should login an existing user via Google', async () => {
      mockVerifyIdToken.mockResolvedValue({
        getPayload: () => ({
          email: 'existing@example.com',
          name: 'Existing User',
          picture: 'http://example.com/pic2.jpg',
          sub: 'google_456',
        }),
      });

      prismaMock.account.findUnique.mockResolvedValue({
        id: 1,
        userId: 2,
        provider: 'google',
        providerAccountId: 'google_456',
        user: {
          id: 2,
          email: 'existing@example.com',
          name: 'Existing User',
          picture: 'http://example.com/pic2.jpg',
          username: 'existing_user',
          isAdmin: false,
          createdAt: new Date(),
        },
      } satisfies Account & { user: User });

      const res = await request(app)
        .post('/api/v1/auth/google')
        .send({ credential: 'mock_google_token_2' });

      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('token');
      expect(res.body.user).toHaveProperty('email', 'existing@example.com');
      expect(res.body.user).toHaveProperty('isNewUser', false);
    });
  });

  describe('Test Username Auth', () => {
    it('should register a new user with username successfully', async () => {
      prismaMock.account.findUnique.mockResolvedValue(null);
      prismaMock.user.findFirst.mockResolvedValue(null);

      prismaMock.user.create.mockResolvedValue({
        id: 10,
        email: 'tester@test.local',
        name: 'tester',
        picture: null,
        createdAt: new Date(),
      } as User);

      const res = await request(app)
        .post('/api/v1/auth/register')
        .send({ username: 'tester' });

      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('token');
      expect(res.body).toHaveProperty('mercureToken');
      expect(res.body.user).toMatchObject({
        id: 10,
        username: 'tester',
        email: 'tester@test.local',
        name: 'tester',
        isNewUser: true,
      });
      expect(prismaMock.user.create).toHaveBeenCalled();
    });

    it('should return 400 on register if username already exists', async () => {
      prismaMock.account.findUnique.mockResolvedValue({
        id: 1,
        userId: 10,
        provider: 'test-username',
        providerAccountId: 'tester',
      } as Account);

      const res = await request(app)
        .post('/api/v1/auth/register')
        .send({ username: 'tester' });

      expect(res.status).toBe(400);
      expect(res.body).toHaveProperty('error', 'Username already exists');
    });

    it('should login an existing test user by username', async () => {
      prismaMock.account.findUnique.mockResolvedValue({
        id: 1,
        userId: 10,
        provider: 'test-username',
        providerAccountId: 'tester',
        user: {
          id: 10,
          email: 'tester@test.local',
          name: 'tester',
          username: 'tester',
          picture: null,
          isAdmin: false,
          createdAt: new Date(),
        },
      } satisfies Account & { user: User });

      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({ username: 'tester' });

      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('token');
      expect(res.body.user).toMatchObject({
        id: 10,
        username: 'tester',
        email: 'tester@test.local',
      });
    });

    it('should return 401 on login if user not found', async () => {
      prismaMock.account.findUnique.mockResolvedValue(null);
      prismaMock.user.findFirst.mockResolvedValue(null);

      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({ username: 'unknown' });

      expect(res.status).toBe(401);
      expect(res.body).toHaveProperty('error', 'User not found');
    });
  });

  describe('GET /me', () => {
    it('should get current user profile for /me', async () => {
      const userId = 42;
      const email = 'test_me@example.com';
      const token = jwt.sign({ id: userId, email, username: 'test_me' }, JWT_SECRET, { expiresIn: '1h' });

      prismaMock.user.findUnique.mockResolvedValue({
        id: userId,
        email,
        name: 'Test Me',
        picture: null,
        createdAt: new Date(),
        accounts: [],
      } as User & { accounts: Account[] });

      const res = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        user: {
          id: userId,
          email,
          username: 'test_me',
          features: { multipleDictionaries: false, cardImages: false },
        }
      });
    });

    it('reports the features enabled for the user on /me', async () => {
      const token = jwt.sign({ id: 42, email: 'f@example.com', username: 'f' }, JWT_SECRET, { expiresIn: '1h' });
      prismaMock.user.findUnique.mockResolvedValue({
        id: 42, email: 'f@example.com', name: 'F', picture: null, createdAt: new Date(), accounts: [],
      } as unknown as User & { accounts: Account[] });
      prismaMock.userFeatureFlag.findMany.mockResolvedValue([
        { feature: UserFeature.CARD_IMAGES, enabled: true } as UserFeatureFlag,
      ]);

      const res = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`);

      expect(res.body.user.features).toEqual({ multipleDictionaries: false, cardImages: true });
    });
  });
});
