import type { FastifyInstance } from 'fastify';
import { prisma } from '../lib/prisma';
import { badRequest } from '../lib/errors';
import { getDefaultPbMunicipalities, getDefaultPbState, PB_MUNICIPALITIES, PB_DEFAULT, PB_SECRETARIES } from '../data/pb-defaults';

function isDbConfigured() {
  return Boolean(process.env.DATABASE_URL);
}

function getDefaultPbSecretaries() {
  return PB_SECRETARIES.map((s, index) => ({
    id: `pb-sec-${index + 1}`,
    name: s.name,
    emoji: s.emoji,
  }));
}

export function catalogRoutes(app: FastifyInstance) {
  // Lista os Estados ativos (multiestado)
  app.get('/states', async () => {
    if (!isDbConfigured()) {
      return { states: [{ id: getDefaultPbState().id, code: PB_DEFAULT.code, name: PB_DEFAULT.name, slug: PB_DEFAULT.slug }] };
    }
    try {
      const states = await prisma.state.findMany({
        where: { active: true },
        orderBy: { name: 'asc' },
        select: { id: true, code: true, name: true, slug: true },
      });
      if (states.length === 0) {
        return { states: [{ id: getDefaultPbState().id, code: PB_DEFAULT.code, name: PB_DEFAULT.name, slug: PB_DEFAULT.slug }] };
      }
      return { states };
    } catch (error) {
      app.log.error({ err: error }, 'fallback /states para dados padrão');
      return { states: [{ id: getDefaultPbState().id, code: PB_DEFAULT.code, name: PB_DEFAULT.name, slug: PB_DEFAULT.slug }] };
    }
  });

  // Resolve um município pelo slug (usado para URL direta /:municipio)
  app.get('/municipalities/resolve/:slug', async (request, reply) => {
    const { slug } = request.params as { slug: string };
    const normalized = slug.trim().toLowerCase();
    if (!normalized) {
      reply.status(400).send({ error: 'Slug inválido', code: 'BAD_REQUEST' });
      return;
    }

    // Fallback local (sem banco) para PB
    const resolveFromDefaults = () => {
      const compact = normalized.replace(/-/g, '');
      const found = PB_MUNICIPALITIES.find((m) => m.slug === normalized || m.slug.replace(/-/g, '') === compact);
      if (!found) return null;
      return {
        municipality: { id: `pb-${found.slug}`, name: found.name, slug: found.slug },
        state: { id: getDefaultPbState().id, code: PB_DEFAULT.code, name: PB_DEFAULT.name, slug: PB_DEFAULT.slug },
      };
    };

    if (!isDbConfigured()) {
      const local = resolveFromDefaults();
      if (!local) {
        reply.status(404).send({ error: 'Município não encontrado', code: 'NOT_FOUND' });
        return;
      }
      return local;
    }

    const select = {
      id: true,
      name: true,
      slug: true,
      state: { select: { id: true, code: true, name: true, slug: true } },
    } as const;

    try {
      let municipality = await prisma.municipality.findFirst({
        where: { slug: normalized, active: true, state: { active: true } },
        select,
      });

      // Tolerância: aceita URL sem hífen (ex.: /campinagrande) além de /campina-grande
      if (!municipality) {
        const compact = normalized.replace(/-/g, '');
        const candidates = await prisma.municipality.findMany({
          where: { active: true, state: { active: true } },
          select,
        });
        municipality = candidates.find((m) => m.slug.replace(/-/g, '') === compact) ?? null;
      }

      if (municipality) {
        return {
          municipality: { id: municipality.id, name: municipality.name, slug: municipality.slug },
          state: municipality.state,
        };
      }
    } catch (error) {
      app.log.error({ err: error }, 'erro ao resolver município no banco; tentando fallback local');
    }

    const local = resolveFromDefaults();
    if (!local) {
      reply.status(404).send({ error: 'Município não encontrado', code: 'NOT_FOUND' });
      return;
    }
    return local;
  });

  // Municípios de um Estado
  app.get('/states/:code/municipalities', async (request, reply) => {
    const { code } = request.params as { code: string };
    const stateCode = code.toUpperCase();

    if (stateCode === 'PB' && !isDbConfigured()) {
      return {
        state: { id: getDefaultPbState().id, code: PB_DEFAULT.code, name: PB_DEFAULT.name, slug: PB_DEFAULT.slug },
        municipalities: getDefaultPbMunicipalities().map(({ id, name, slug }) => ({ id, name, slug })),
      };
    }

    try {
      const state = await prisma.state.findUnique({ where: { code: stateCode } });
      if (!state) {
        if (stateCode === 'PB') {
          return {
            state: { id: getDefaultPbState().id, code: PB_DEFAULT.code, name: PB_DEFAULT.name, slug: PB_DEFAULT.slug },
            municipalities: getDefaultPbMunicipalities().map(({ id, name, slug }) => ({ id, name, slug })),
          };
        }
        reply.status(404).send({ error: 'Estado não encontrado', code: 'NOT_FOUND' });
        return;
      }
      const municipalities = await prisma.municipality.findMany({
        where: { stateId: state.id, active: true },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        select: { id: true, name: true, slug: true },
      });
      if (municipalities.length === 0 && stateCode === 'PB') {
        return {
          state: { id: state.id, code: state.code, name: state.name, slug: state.slug },
          municipalities: getDefaultPbMunicipalities().map(({ id, name, slug }) => ({ id, name, slug })),
        };
      }
      return { state: { id: state.id, code: state.code, name: state.name, slug: state.slug }, municipalities };
    } catch (error) {
      app.log.error({ err: error }, 'erro ao listar municípios; tentando fallback local');
      if (stateCode === 'PB') {
        return {
          state: { id: getDefaultPbState().id, code: PB_DEFAULT.code, name: PB_DEFAULT.name, slug: PB_DEFAULT.slug },
          municipalities: getDefaultPbMunicipalities().map(({ id, name, slug }) => ({ id, name, slug })),
        };
      }
      reply.status(500).send({ error: 'Erro interno do servidor.', code: 'INTERNAL_ERROR' });
      return;
    }
  });

  // Secretarias de um Estado
  app.get('/states/:code/secretaries', async (request, reply) => {
    const { code } = request.params as { code: string };
    const stateCode = code.toUpperCase();

    const fallback = () => ({
      state: { id: getDefaultPbState().id, code: stateCode, name: stateCode === 'PB' ? PB_DEFAULT.name : stateCode },
      secretaries: stateCode === 'PB' ? getDefaultPbSecretaries() : [],
    });

    if (!isDbConfigured()) {
      return fallback();
    }
    try {
      const state = await prisma.state.findUnique({ where: { code: stateCode } });
      if (!state) {
        if (stateCode === 'PB') return fallback();
        reply.status(404).send({ error: 'Estado não encontrado', code: 'NOT_FOUND' });
        return;
      }
      const secretaries = await prisma.secretary.findMany({
        where: { stateId: state.id, active: true },
        orderBy: { order: 'asc' },
        select: { id: true, name: true, emoji: true },
      });
      if (secretaries.length === 0 && stateCode === 'PB') return fallback();
      return { state: { id: state.id, code: state.code, name: state.name }, secretaries };
    } catch (error) {
      app.log.error({ err: error }, 'fallback /states/:code/secretaries');
      if (stateCode === 'PB') return fallback();
      reply.status(500).send({ error: 'Erro interno do servidor.', code: 'INTERNAL_ERROR' });
      return;
    }
  });

  // Endpoint compatível solicitado para diagnóstico: lista municípios (PB por padrão)
  app.get('/municipalities', async (request) => {
    const { stateCode = 'PB' } = (request.query ?? {}) as { stateCode?: string };
    const code = String(stateCode).toUpperCase();
    if (code === 'PB') {
      if (!isDbConfigured()) {
        return { municipalities: getDefaultPbMunicipalities().map(({ id, name, slug }) => ({ id, name, slug })) };
      }
      try {
        const state = await prisma.state.findUnique({ where: { code: 'PB' } });
        if (state) {
          const municipalities = await prisma.municipality.findMany({
            where: { stateId: state.id, active: true },
            orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
            select: { id: true, name: true, slug: true },
          });
          if (municipalities.length > 0) return { municipalities };
        }
      } catch (error) {
        app.log.error({ err: error }, 'fallback /municipalities para padrão PB');
      }
      return { municipalities: getDefaultPbMunicipalities().map(({ id, name, slug }) => ({ id, name, slug })) };
    }
    return { municipalities: [] };
  });

  // Validação auxiliar usada pelo POST de avaliação
  app.get('/meta', async () => {
    const pbFallback = {
      states: [{
        id: getDefaultPbState().id,
        code: PB_DEFAULT.code,
        name: PB_DEFAULT.name,
        slug: PB_DEFAULT.slug,
        secretaries: getDefaultPbSecretaries(),
      }],
    };

    if (!isDbConfigured()) return pbFallback;
    try {
      const states = await prisma.state.findMany({
        where: { active: true },
        orderBy: { name: 'asc' },
        select: {
          id: true,
          code: true,
          name: true,
          slug: true,
          secretaries: {
            where: { active: true },
            orderBy: { order: 'asc' },
            select: { id: true, name: true, emoji: true },
          },
        },
      });
      if (states.length === 0) return pbFallback;
      // Garante que PB sempre tenha secretarias no fallback caso banco esteja incompleto
      return {
        states: states.map((s) => ({
          ...s,
          secretaries: s.secretaries.length > 0 ? s.secretaries : (s.code === 'PB' ? getDefaultPbSecretaries() : s.secretaries),
        })),
      };
    } catch (error) {
      app.log.error({ err: error }, 'fallback /meta para padrão PB');
      return pbFallback;
    }
  });
}
