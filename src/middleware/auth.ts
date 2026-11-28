import { sign, verify } from 'hono/jwt';
import type { MiddlewareHandler } from 'hono';
import type { AppBindings } from '../types';

const SEVEN_DAYS_IN_SECONDS = 60 * 60 * 24 * 7;

function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET || process.env.JWT_SECRET_KEY;
  if (secret && secret.trim().length > 0) {
    return secret;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET não configurado no ambiente de produção.');
  }
  return 'dev-only-amigo-secreto-secret-key-change-me';
}

export async function issueToken(accountId: string, username: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return sign(
    {
      sub: accountId,
      username,
      iat: now,
      exp: now + SEVEN_DAYS_IN_SECONDS,
    },
    getJwtSecret(),
    'HS256'
  );
}

export const authMiddleware: MiddlewareHandler<AppBindings> = async (c, next) => {
  const authHeader = c.req.header('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return c.json({ error: 'Token de autenticação não informado.' }, 401);
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return c.json({ error: 'Token de autenticação vazio.' }, 401);
  }

  try {
    const payload = await verify(token, getJwtSecret(), 'HS256');
    const accountId =
      (typeof payload.sub === 'string' && payload.sub) ||
      (typeof payload.accountId === 'string' && payload.accountId);

    if (!accountId) {
      return c.json({ error: 'Token inválido.' }, 401);
    }

    c.set('accountId', accountId);
    await next();
  } catch {
    return c.json({ error: 'Sessão inválida ou expirada. Faça login novamente.' }, 401);
  }
};
