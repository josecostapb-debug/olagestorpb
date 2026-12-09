import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { PB_DEFAULT, PB_MUNICIPALITIES, PB_SECRETARIES } from '../src/data/pb-defaults';

const prisma = new PrismaClient();

async function main() {
  if (!process.env.DATABASE_URL) {
    console.warn('[seed] DATABASE_URL não definida. Seed ignorado com segurança (nenhum dado alterado).');
    return;
  }

  const adminEmail = (process.env.ADMIN_EMAIL ?? 'admin@olagestorpb.com.br').toLowerCase().trim() || 'admin@olagestorpb.com.br';
  const adminPassword = process.env.ADMIN_PASSWORD?.trim();

  // Paraíba (idempotente)
  const pb = await prisma.state.upsert({
    where: { code: 'PB' },
    update: { name: PB_DEFAULT.name, slug: PB_DEFAULT.slug, active: true },
    create: { code: PB_DEFAULT.code, name: PB_DEFAULT.name, slug: PB_DEFAULT.slug, active: true },
  });
  console.log('[seed] Estado PB pronto:', pb.id);

  // Secretarias (idempotente; não apaga existentes)
  for (let i = 0; i < PB_SECRETARIES.length; i += 1) {
    const s = PB_SECRETARIES[i];
    await prisma.secretary.upsert({
      where: { stateId_name: { stateId: pb.id, name: s.name } },
      update: { emoji: s.emoji, order: i, active: true },
      create: { name: s.name, emoji: s.emoji, order: i, stateId: pb.id, active: true },
    });
  }
  console.log(`[seed] Secretarias garantidas: ${PB_SECRETARIES.length}`);

  // Municípios (idempotente; não apaga existentes)
  for (let i = 0; i < PB_MUNICIPALITIES.length; i += 1) {
    const m = PB_MUNICIPALITIES[i];
    await prisma.municipality.upsert({
      where: { stateId_slug: { stateId: pb.id, slug: m.slug } },
      update: { name: m.name, active: true, sortOrder: i },
      create: { name: m.name, slug: m.slug, stateId: pb.id, active: true, sortOrder: i },
    });
  }
  console.log(`[seed] Municípios garantidos: ${PB_MUNICIPALITIES.length}`);

  // Super Admin (idempotente; cria ou atualiza senha/role/ativo SEM apagar outros usuários)
  if (!adminPassword) {
    console.warn('[seed] ADMIN_PASSWORD não definida. Seed de admin ignorado (nenhum usuário foi alterado).');
    console.warn('[seed] Defina ADMIN_EMAIL=admin@olagestorpb.com.br e ADMIN_PASSWORD para criar/atualizar o administrador.');
    return;
  }

  const passwordHash = await bcrypt.hash(adminPassword, 10);
  const existing = await prisma.user.findUnique({ where: { email: adminEmail } });
  if (!existing) {
    await prisma.user.create({
      data: {
        name: 'Super Administrador',
        email: adminEmail,
        passwordHash,
        role: 'SUPER_ADMIN',
        stateId: pb.id,
        active: true,
      },
    });
    console.log('[seed] Super admin criado:', adminEmail);
  } else {
    await prisma.user.update({
      where: { email: adminEmail },
      data: {
        passwordHash,
        role: 'SUPER_ADMIN',
        active: true,
        stateId: existing.stateId ?? pb.id,
      },
    });
    console.log('[seed] Super admin atualizado (senha/role/ativo garantidos):', adminEmail);
  }
}

main()
  .catch((error) => {
    console.error('[seed] erro:', error);
    process.exit(1);
  })
  .finally(() => {
    void prisma.$disconnect();
  });
