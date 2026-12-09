import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { prisma } from '../lib/prisma';
import { badRequest, unauthorized } from '../lib/errors';
import { authenticate } from '../middleware/auth';

const AUTH_COOKIE = 'AUTH_COOKIE';

function isDbConfigured() {
  return Boolean(process.env.DATABASE_URL);
}

function sanitizeUser(user: {
  id: string;
  name: string;
  email: string;
  role: string;
  stateId: string | null;
  municipalityId: string | null;
  municipality?: { name: string; slug: string } | null;
  state?: { code: string; name: string } | null;
}) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    stateId: user.stateId,
    municipalityId: user.municipalityId,
    municipality: user.municipality ? { name: user.municipality.name, slug: user.municipality.slug } : null,
    state: user.state ? { code: user.state.code, name: user.state.name } : null,
  };
}

function dbErrorMessage(error: unknown) {
  const e = error as { code?: string; message?: string } | null;
  const code = String(e?.code ?? '');
  const msg = String(e?.message ?? '').toLowerCase();
  if (code === 'P1001' || msg.includes("can't reach database server") || msg.includes('authentication failed') || msg.includes('econnrefused')) {
    return 'Não foi possível conectar ao banco de dados. Verifique DATABASE_URL (host/porta/usuário/senha/banco) no ambiente de produção.';
  }
  if (code === 'P1003' || msg.includes('does not exist')) {
    return 'Banco conectado, mas tabelas não encontradas. Execute as migrations (prisma migrate deploy) no banco de produção.';
  }
  if (msg.includes('the table') && msg.includes('does not exist')) {
    return 'Banco conectado, mas tabelas não encontradas. Execute as migrations (prisma migrate deploy) no banco de produção.';
  }
  return 'Não foi possível acessar o banco de dados. Verifique DATABASE_URL e as migrations no ambiente de produção.';
}

export function authRoutes(app: FastifyInstance) {
  app.post('/login', async (request, reply) => {
    const { email, password } = (request.body ?? {}) as { email?: string; password?: string };

    if (!email || !password) {
      throw badRequest('Informe e-mail e senha.');
    }

    if (!isDbConfigured()) {
      reply.status(503).send({
        error: 'Banco de dados não configurado (DATABASE_URL). Configure o banco no ambiente de produção e rode migrations/seed.',
        code: 'DB_NOT_CONFIGURED',
      });
      return;
    }

    try {
      const user = await prisma.user.findUnique({
        where: { email: email.toLowerCase().trim() },
        include: {
          municipality: { select: { name: true, slug: true } },
          state: { select: { code: true, name: true } },
        },
      });

      if (!user || !user.active) {
        throw unauthorized('Credenciais inválidas.');
      }

      const valid = await bcrypt.compare(password, user.passwordHash);
      if (!valid) {
        throw unauthorized('Credenciais inválidas.');
      }

      const token = request.server.jwt.sign({
        sub: user.id,
        email: user.email,
        role: user.role,
        stateId: user.stateId,
        municipalityId: user.municipalityId,
      });

      reply.setCookie(AUTH_COOKIE, token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        // 7 dias por padrão (mesma janela do JWT)
        maxAge: 60 * 60 * 24 * 7,
      });

      return { user: sanitizeUser(user) };
    } catch (error) {
      if (error && typeof error === 'object' && 'statusCode' in error) {
        throw error;
      }
      request.log.error({ err: error }, 'erro no login');
      reply.status(503).send({
        error: dbErrorMessage(error),
        code: 'DB_UNAVAILABLE',
      });
      return;
    }
  });

  app.post('/logout', async (_request, reply) => {
    reply.clearCookie(AUTH_COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/me', { preHandler: authenticate }, async (request, reply) => {
    if (!isDbConfigured()) {
      reply.status(503).send({ error: 'Banco de dados não configurado (DATABASE_URL).', code: 'DB_NOT_CONFIGURED' });
      return;
    }
    try {
      const user = await prisma.user.findUnique({
        where: { id: request.auth!.id },
        include: {
          municipality: { select: { name: true, slug: true } },
          state: { select: { code: true, name: true } },
        },
      });
      if (!user) throw unauthorized('Usuário não encontrado.');
      return { user: sanitizeUser(user) };
    } catch (error) {
      if (error && typeof error === 'object' && 'statusCode' in error) throw error;
      request.log.error({ err: error }, 'erro no /me');
      reply.status(503).send({ error: dbErrorMessage(error), code: 'DB_UNAVAILABLE' });
      return;
    }
  });
}
