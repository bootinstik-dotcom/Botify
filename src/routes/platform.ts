import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { env } from '../lib/env.js';

const adminOnly = (role?: string) => role === 'OWNER' || role === 'ADMIN';
const altareBase = 'https://console.altare.gg/api';
const safeId = z.string().min(2).max(100).regex(/^[A-Za-z0-9_-]+$/);
let tenantCache: { id: string; expiresAt: number } | null = null;

function getAltareToken() {
  // ALTARE_API_TOKEN may be injected by the hosting integration.
  // Custom fallbacks are supported because Altare reserves ALTARE_* variable names.
  return env.ALTARE_API_TOKEN || env.BOTIFY_ALTARE_TOKEN || env.ALTARE_TOKEN || '';
}

async function altareRequest(path: string, init: RequestInit = {}) {
  const token = getAltareToken();
  if (!token) throw new Error('ALTARE_TOKEN_NOT_AVAILABLE');
  const response = await fetch(`${altareBase}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      ...(init.headers ?? {})
    },
    signal: AbortSignal.timeout(15_000)
  });
  const body = await response.json().catch(() => ({})) as Record<string, any>;
  if (!response.ok) {
    const code = body?.code || body?.error || '';
    const err = new Error(
      response.status === 401 ? 'ALTARE_TOKEN_INVALID_OR_REVOKED' :
      response.status === 403 ? 'ALTARE_TOKEN_MISSING_SCOPE' :
      response.status === 404 ? 'ALTARE_RESOURCE_NOT_FOUND' :
      response.status === 429 ? 'ALTARE_RATE_LIMIT' :
      code || 'ALTARE_REQUEST_FAILED'
    );
    (err as any).statusCode = response.status;
    throw err;
  }
  return body;
}

async function getTenantId() {
  if (tenantCache && tenantCache.expiresAt > Date.now()) return tenantCache.id;
  const tokenInfo = await altareRequest('/api-tokens/self');
  const id = tokenInfo?.team?.id;
  if (typeof id !== 'string' || !id) throw new Error('ALTARE_TEAM_ID_NOT_RETURNED');
  tenantCache = { id, expiresAt: Date.now() + 10 * 60 * 1000 };
  return id;
}

async function altare(path: string, init: RequestInit = {}) {
  const tenantId = await getTenantId();
  return altareRequest(`/tenants/${encodeURIComponent(tenantId)}${path}`, init);
}

const platformRoutes: FastifyPluginAsync = async app => {
  app.get('/ai/status', { preHandler: app.authenticate }, async () => ({
    configured: Boolean(env.GEMINI_API_KEY),
    model: env.GEMINI_MODEL
  }));

  app.post('/ai/chat', { preHandler: app.authenticate }, async (request, reply) => {
    if (!env.GEMINI_API_KEY) return reply.code(503).send({ error: 'GEMINI_NOT_CONFIGURED' });
    const parsed = z.object({
      message: z.string().trim().min(1).max(6000),
      history: z.array(z.object({
        role: z.enum(['user','model']),
        text: z.string().max(4000)
      })).max(12).default([])
    }).safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_REQUEST' });

    const contents = [
      ...parsed.data.history.map(item => ({ role: item.role, parts: [{ text: item.text }] })),
      { role: 'user', parts: [{ text: parsed.data.message }] }
    ];
    try {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(env.GEMINI_MODEL)}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: 'You are BOTIFY AI, a helpful Persian-first assistant inside a Telegram bot hosting and management platform. Give practical, safe, concise answers. Never claim to execute server operations; only the platform controls can do that.' }] },
          contents,
          generationConfig: { temperature: 0.6, maxOutputTokens: 1200 }
        }),
        signal: AbortSignal.timeout(45_000)
      });
      const payload = await response.json() as any;
      if (!response.ok) {
        request.log.error({ status: response.status, providerCode: payload?.error?.status }, 'Gemini request failed');
        return reply.code(response.status === 429 ? 429 : 502).send({
          error: response.status === 429 ? 'GEMINI_RATE_LIMIT' : 'GEMINI_REQUEST_FAILED'
        });
      }
      const text = (payload.candidates?.[0]?.content?.parts ?? []).map((p: any) => p.text ?? '').join('').trim();
      if (!text) return reply.code(502).send({ error: 'GEMINI_EMPTY_RESPONSE' });
      return { text, model: env.GEMINI_MODEL };
    } catch (error) {
      request.log.error({ err: error }, 'Gemini connection failed');
      return reply.code(502).send({ error: 'GEMINI_UNAVAILABLE' });
    }
  });

  app.get('/admin/platform/status', { preHandler: app.authenticate }, async (request, reply) => {
    if (!adminOnly(request.authUser?.role)) return reply.code(403).send({ error: 'FORBIDDEN' });
    const tokenConfigured = Boolean(getAltareToken());
    if (!tokenConfigured) return { altareConfigured: false, tenantConfigured: false, provider: 'ALTARE' };
    try {
      const info = await altareRequest('/api-tokens/self');
      tenantCache = { id: String(info.team.id), expiresAt: Date.now() + 10 * 60 * 1000 };
      return {
        altareConfigured: true,
        tenantConfigured: Boolean(info.team?.id),
        teamName: info.team?.name ?? null,
        scopes: Array.isArray(info.scopes) ? info.scopes : [],
        provider: 'ALTARE'
      };
    } catch (error) {
      return reply.code(502).send({ error: error instanceof Error ? error.message : 'ALTARE_REQUEST_FAILED' });
    }
  });

  app.get('/admin/platform/servers', { preHandler: app.authenticate }, async (request, reply) => {
    if (!adminOnly(request.authUser?.role)) return reply.code(403).send({ error: 'FORBIDDEN' });
    try {
      const data = await altare('/servers');
      return { servers: data.items ?? [] };
    } catch (error) {
      const code = error instanceof Error ? error.message : 'ALTARE_REQUEST_FAILED';
      return reply.code(code === 'ALTARE_TOKEN_NOT_AVAILABLE' ? 503 : 502).send({ error: code });
    }
  });

  app.post('/admin/platform/servers/:serverId/power', { preHandler: app.authenticate }, async (request, reply) => {
    if (!adminOnly(request.authUser?.role)) return reply.code(403).send({ error: 'FORBIDDEN' });
    const params = z.object({ serverId: safeId }).safeParse(request.params);
    const body = z.object({ signal: z.enum(['start','stop','restart']) }).safeParse(request.body);
    if (!params.success || !body.success) return reply.code(400).send({ error: 'INVALID_REQUEST' });
    try {
      const data = await altare(`/servers/${encodeURIComponent(params.data.serverId)}/power`, {
        method: 'POST', body: JSON.stringify(body.data)
      });
      await app.prisma.auditLog.create({ data: {
        actorId: request.authUser!.sub, action: 'BOT_UPDATED', entityType: 'AltareServer',
        entityId: params.data.serverId, metadata: { signal: body.data.signal }
      } });
      return { ok: true, result: data };
    } catch (error) {
      const code = error instanceof Error ? error.message : 'ALTARE_REQUEST_FAILED';
      return reply.code(502).send({ error: code });
    }
  });

  app.post('/admin/platform/servers/:serverId/deploy', { preHandler: app.authenticate }, async (request, reply) => {
    if (!adminOnly(request.authUser?.role)) return reply.code(403).send({ error: 'FORBIDDEN' });
    const params = z.object({ serverId: safeId }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: 'INVALID_REQUEST' });
    try {
      const data = await altare(`/servers/${encodeURIComponent(params.data.serverId)}/git/deploy`, {
        method: 'POST', body: JSON.stringify({ ref: 'main' })
      });
      await app.prisma.auditLog.create({ data: {
        actorId: request.authUser!.sub, action: 'DEPLOYMENT_REQUESTED',
        entityType: 'AltareServer', entityId: params.data.serverId
      } });
      return { ok: true, deployment: data.deployment ?? data };
    } catch (error) {
      const code = error instanceof Error ? error.message : 'ALTARE_REQUEST_FAILED';
      return reply.code(502).send({ error: code });
    }
  });

  app.get('/admin/platform/servers/:serverId/logs', { preHandler: app.authenticate }, async (request, reply) => {
    if (!adminOnly(request.authUser?.role)) return reply.code(403).send({ error: 'FORBIDDEN' });
    const params = z.object({ serverId: safeId }).safeParse(request.params);
    const query = z.object({
      limit: z.coerce.number().int().min(1).max(1000).default(200),
      stream: z.enum(['all','stdout','stderr']).default('all')
    }).safeParse(request.query);
    if (!params.success || !query.success) return reply.code(400).send({ error: 'INVALID_REQUEST' });
    try {
      const data = await altare(`/servers/${encodeURIComponent(params.data.serverId)}/logs?limit=${query.data.limit}&stream=${query.data.stream}`);
      return { lines: data.lines ?? [], next: data.next ?? null };
    } catch (error) {
      const code = error instanceof Error ? error.message : 'ALTARE_REQUEST_FAILED';
      return reply.code(502).send({ error: code });
    }
  });
};

export default platformRoutes;
