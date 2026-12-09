import 'dotenv/config';
import { buildApp } from './app';
import { prisma } from './lib/prisma';
import { ApiError } from './lib/errors';

async function bootstrap() {
  // Não bloquear a inicialização do servidor por causa do banco.
  void (async () => {
    try {
      await prisma.$connect();
      await prisma.$queryRaw`SELECT 1`;
      console.log('[boot] Conexão com o banco OK.');
    } catch (error) {
      const e = error as { code?: string; message?: string };
      console.error('[boot] Aviso: banco de dados indisponível na inicialização.', {
        code: e?.code,
        message: e?.message,
      });
      console.error('[boot] Dica: confira DATABASE_URL, acesso de rede/host do MySQL e se as migrations foram executadas.');
    }
  })();

  const app = buildApp();

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ApiError) {
      reply.status(error.statusCode).send({ error: error.message, code: error.code });
      return;
    }
    request.log.error({ err: error }, 'erro não tratado');
    reply
      .status(500)
      .send({ error: 'Erro interno do servidor.', code: 'INTERNAL_ERROR' });
  });

  try {
    await app.listen({ port: Number(process.env.PORT) || 3000, host: '0.0.0.0' });
    console.log('[boot] Servidor iniciado.');
  } catch (error) {
    console.error('[boot] Erro ao iniciar servidor:', error);
    process.exit(1);
  }
}

bootstrap();
