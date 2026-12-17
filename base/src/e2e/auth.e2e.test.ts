import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import app from '../app';
import { env } from '../core/env';
import { prisma } from '../prisma';
import { clearDatabase } from './helpers';

describe('Auth E2E', () => {
  beforeEach(async () => {
    await clearDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('a registered user logs in again later and is recognised by the session', async () => {
    const registered = await request(app).post('/api/v1/auth/register').send({ username: 'auth_e2e_user' });
    expect(registered.status).toBe(200);
    expect(registered.body.user).toMatchObject({ username: 'auth_e2e_user', isAnonymous: false, isNewUser: true });

    const login = await request(app).post('/api/v1/auth/login').send({ username: 'auth_e2e_user' });

    expect(login.status).toBe(200);
    expect(login.body.user.id).toBe(registered.body.user.id);
    const me = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${login.body.token}`);
    expect(me.status).toBe(200);
    expect(me.body.user).toMatchObject({ id: registered.body.user.id, username: 'auth_e2e_user', isAnonymous: false });
  });

  it('a name that is taken cannot be registered again', async () => {
    const first = await request(app).post('/api/v1/auth/register').send({ username: 'taken' });

    const again = await request(app).post('/api/v1/auth/register').send({ username: 'taken' });

    expect(again.status).toBe(400);
    expect(again.body.error).toBe('Username already exists');
    expect(await prisma.user.count()).toBe(1);
    expect((await request(app).post('/api/v1/auth/login').send({ username: 'taken' })).body.user.id).toBe(first.body.user.id);
  });

  it('an unknown name cannot log in', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({ username: 'nobody' });

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'User not found' });
    expect(res.body.token).toBeUndefined();
  });

  it.each([
    ['no token', undefined],
    ['a malformed token', 'Bearer not-a-jwt'],
    ['a token signed with another key', `Bearer ${jwt.sign({ id: 1, username: 'forged' }, 'not-the-secret')}`],
    ['an expired token', `Bearer ${jwt.sign({ id: 1, username: 'old', exp: Math.floor(Date.now() / 1000) - 60 }, env.JWT_SECRET)}`],
  ])('refuses a request with %s', async (_case, authorization) => {
    const req = request(app).get('/api/v1/dictionaries');
    const res = await (authorization ? req.set('Authorization', authorization) : req);

    expect(res.status).toBe(401);
    expect(res.body.dictionaries).toBeUndefined();
  });
});
