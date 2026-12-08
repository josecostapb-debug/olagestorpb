export function loadEnv() {
  const isProduction = process.env.NODE_ENV === 'production';

  const databaseUrl = process.env.DATABASE_URL;
  const jwtSecret = process.env.JWT_SECRET;

  if (!databaseUrl) {
    console.warn('[env] DATABASE_URL não definida. O servidor vai iniciar, mas rotas que usam banco podem falhar.');
  }
  if (!jwtSecret) {
    console.warn('[env] JWT_SECRET não definida. Usando segredo temporário (defina JWT_SECRET em produção).');
  }

  const corsVar = process.env.CORS_ORIGIN;
  const corsSetExplicitly = corsVar !== undefined && corsVar.trim() !== '';
  const corsOrigin = corsSetExplicitly
    ? corsVar!.split(',').map((s) => s.trim()).filter(Boolean)
    : isProduction ? [] : ['*'];

  if (isProduction && corsSetExplicitly && corsOrigin.length === 1 && corsOrigin[0] === '*') {
    throw new Error('CORS_ORIGIN não pode ser "*" em produção.');
  }

  return {
    databaseUrl: databaseUrl ?? '',
    jwtSecret: jwtSecret ?? 'dev-only-insecure-jwt-secret-change-me',
    jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '7d',
    port: Number(process.env.PORT) || 3000,
    corsOrigin,
    isProduction,
  };
}

export type Env = ReturnType<typeof loadEnv>;
