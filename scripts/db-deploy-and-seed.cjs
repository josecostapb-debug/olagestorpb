'use strict';
const { execSync } = require('node:child_process');

function run(cmd) {
  console.log(`\n> ${cmd}`);
  execSync(cmd, { stdio: 'inherit' });
}

if (!process.env.DATABASE_URL) {
  console.log('[db-deploy] DATABASE_URL não definida. Pulando migrate/seed com segurança.');
  process.exit(0);
}

run('npx prisma migrate deploy');
run('npm run prisma:seed');
