import type { Request } from 'express';
import jwt from 'jsonwebtoken';

export interface AuthUser {
  id: number;
  name?: string;
  email: string;
  username: string;
}

export function getAuthUser(req: Request): AuthUser {
  const user = req.user;

  if (!user) {
    throw new Error('User not authenticated');
  }

  return {
    id: user.id,
    email: user.email,
    username: user.username || user.name || user.email,
    name: user.name,
  };
}

/**
 * Anonymous users have no other credential than this token: losing it loses their words,
 * so it lives for a year. Registered users can sign in again, so theirs is shorter.
 * Both are renewed by POST /auth/refresh every time the app starts.
 */
export const ANONYMOUS_TOKEN_TTL = '365d';
export const ACCOUNT_TOKEN_TTL = '30d';

export function issueAccessToken(
  claims: { id: number; email: string; username: string },
  options: { anonymous: boolean },
  secret: string
): string {
  return jwt.sign({ id: claims.id, email: claims.email, username: claims.username }, secret, {
    expiresIn: options.anonymous ? ANONYMOUS_TOKEN_TTL : ACCOUNT_TOKEN_TTL,
  });
}
