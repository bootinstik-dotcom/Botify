import fp from 'fastify-plugin';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { verifySession, type SessionClaims } from '../lib/session.js';

declare module 'fastify' {
  interface FastifyRequest { authUser: SessionClaims | null }
}

const authPlugin: FastifyPluginAsync = fp(async app => {
  app.decorateRequest('authUser', null);
  app.decorate('authenticate', async (request: FastifyRequest, reply: any) => {
    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer ')) return reply.code(401).send({ error: 'AUTH_REQUIRED' });
    try {
      request.authUser = verifySession(header.slice(7));
      const current = await app.prisma.user.findUnique({ where: { id: request.authUser.sub }, select: { id: true, role: true, status: true } });
      if (!current || current.status !== 'ACTIVE') return reply.code(403).send({ error: 'ACCOUNT_NOT_ACTIVE' });
      request.authUser.role = current.role;
    } catch {
      return reply.code(401).send({ error: 'INVALID_OR_EXPIRED_SESSION' });
    }
  });
});

declare module 'fastify' {
  interface FastifyInstance {
    authenticate: (request: FastifyRequest, reply: any) => Promise<void>;
  }
}

export default authPlugin;
