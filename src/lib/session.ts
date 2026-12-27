import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from './env.js';

export type SessionClaims = { sub: string; role: string; exp: number };
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
const sign = (payload: string) => createHmac('sha256', env.SESSION_SECRET).update(payload).digest('base64url');

export function issueSession(user: { id: string; role: string }): { token: string; expiresIn: number } {
  const expiresIn = 15 * 60;
  const payload = encode({ sub: user.id, role: user.role, exp: Math.floor(Date.now() / 1000) + expiresIn });
  return { token: `${payload}.${sign(payload)}`, expiresIn };
}

export function verifySession(token: string): SessionClaims {
  const [payload, signature] = token.split('.');
  if (!payload || !signature) throw new Error('Malformed session token');
  const expected = Buffer.from(sign(payload));
  const received = Buffer.from(signature);
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) throw new Error('Invalid session signature');
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as SessionClaims;
  if (!claims.sub || !claims.exp || claims.exp <= Math.floor(Date.now() / 1000)) throw new Error('Session expired');
  return claims;
}
