import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { verifyIdToken } = vi.hoisted(() => ({ verifyIdToken: vi.fn() }));

// Google itself is the only thing replaced: the token check. Everything else runs for real.
vi.mock('google-auth-library', () => ({
  OAuth2Client: class {
    verifyIdToken = verifyIdToken;
  },
}));

vi.mock('../core/env', async (importOriginal) => {
  const original = await importOriginal<typeof import('../core/env')>();
  return { env: { ...original.env, GOOGLE_CLIENT_ID: 'e2e-google-client' } };
});

import app from '../app';
import { prisma } from '../prisma';
import { clearDatabase } from './helpers';

// A browser always holds a session: a visitor who never signed in, or who just signed out, is an
// anonymous user. These tests sign in from such a browser.

async function startAnonymousSession() {
  const res = await request(app).post('/api/v1/auth/anonymous');
  expect(res.status).toBe(201);
  return res.body as { token: string; user: { id: number } };
}

async function addDictionary(token: string, name: string) {
  const res = await request(app)
    .post('/api/v1/dictionaries')
    .set('Authorization', `Bearer ${token}`)
    .send({ name, targetLanguage: 'en', baseLanguage: 'ru' });
  expect(res.status).toBe(201);
}

async function dictionaryNames(token: string) {
  const res = await request(app).get('/api/v1/dictionaries').set('Authorization', `Bearer ${token}`);
  expect(res.status).toBe(200);
  return (res.body.dictionaries as { name: string }[]).map((dictionary) => dictionary.name);
}

function googleSignIn(token: string, profile: { sub: string; email: string; name: string }) {
  verifyIdToken.mockResolvedValue({ getPayload: () => ({ ...profile, picture: null }) });
  return request(app)
    .post('/api/v1/auth/google')
    .set('Authorization', `Bearer ${token}`)
    .send({ credential: 'google-credential' });
}

describe('Signing in from an anonymous session', () => {
  beforeEach(async () => {
    await clearDatabase();
    verifyIdToken.mockReset();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('a returning user gets their own account back, and the anonymous one is left alone', async () => {
    const registered = await request(app).post('/api/v1/auth/register').send({ username: 'returning' });
    expect(registered.status).toBe(200);
    await addDictionary(registered.body.token, 'Account deck');

    const anonymous = await startAnonymousSession();
    await addDictionary(anonymous.token, 'Anonymous deck');

    const login = await request(app)
      .post('/api/v1/auth/login')
      .set('Authorization', `Bearer ${anonymous.token}`)
      .send({ username: 'returning' });

    expect(login.status).toBe(200);
    expect(login.body.user).toMatchObject({ id: registered.body.user.id, isAnonymous: false });
    expect(await dictionaryNames(login.body.token)).toContain('Account deck');
    expect(await dictionaryNames(login.body.token)).not.toContain('Anonymous deck');
    expect(await dictionaryNames(anonymous.token)).toContain('Anonymous deck');
  });

  it('Google sign-in to an existing account switches to it', async () => {
    const profile = { sub: 'google-returning', email: 'returning@example.com', name: 'Returning' };
    const first = await googleSignIn((await startAnonymousSession()).token, profile);
    expect(first.status).toBe(200);
    await addDictionary(first.body.token, 'Google deck');

    const anonymous = await startAnonymousSession();
    const again = await googleSignIn(anonymous.token, profile);

    expect(again.status).toBe(200);
    expect(again.body.user).toMatchObject({ id: first.body.user.id, isNewUser: false, isAnonymous: false });
    expect(await dictionaryNames(again.body.token)).toContain('Google deck');
    const anonymousAccounts = await prisma.account.findMany({ where: { userId: anonymous.user.id } });
    expect(anonymousAccounts.map((account) => account.provider)).toEqual(['anonymous']);
  });

  it('Google sign-in with the email of an existing user links Google to that user', async () => {
    const registered = await request(app).post('/api/v1/auth/register').send({ username: 'shared@example.com' });
    expect(registered.status).toBe(200);
    const anonymous = await startAnonymousSession();

    const res = await googleSignIn(anonymous.token, { sub: 'google-shared', email: 'shared@example.com', name: 'Shared' });

    expect(res.status).toBe(200);
    expect(res.body.user.id).toBe(registered.body.user.id);
    const providers = await prisma.account.findMany({ where: { userId: registered.body.user.id } });
    expect(providers.map((account) => account.provider).sort()).toEqual(['google', 'test-username']);
  });

  it('a new Google account keeps what the visitor already added', async () => {
    const anonymous = await startAnonymousSession();
    await addDictionary(anonymous.token, 'Started anonymously');

    const res = await googleSignIn(anonymous.token, { sub: 'google-new', email: 'new@example.com', name: 'New' });

    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ id: anonymous.user.id, isAnonymous: false });
    expect(await dictionaryNames(res.body.token)).toContain('Started anonymously');
  });
});
