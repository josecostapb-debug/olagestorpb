import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

function createPrismaClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.warn('[prisma] DATABASE_URL não definida. Prisma Client criado sem adapter; conexões de banco falharão até configurar.');
    return new PrismaClient();
  }
  try {
    const adapter = new PrismaPg({ connectionString });
    return new PrismaClient({ adapter });
  } catch (error) {
    console.error('[prisma] Falha ao configurar adapter PostgreSQL. Usando Prisma Client padrão.', error);
    return new PrismaClient();
  }
}

export const prisma = createPrismaClient();