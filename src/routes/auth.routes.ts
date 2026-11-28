import { Hono } from 'hono';
import { credentialsSchema, validateJson } from '../schemas/api.schema';
import { hashPassword, verifyPassword } from '../lib/password';
import { issueToken } from '../middleware/auth';
import { getStore } from '../repositories/store';

export const authRoutes = new Hono();

authRoutes.post('/signup', validateJson(credentialsSchema), async (c) => {
  const { username, password } = c.req.valid('json');
  const store = getStore();

  const existing = await store.findAccountByUsername(username);
  if (existing) {
    return c.json({ error: 'Este nome de usuário já está em uso.' }, 409);
  }

  const passwordHash = await hashPassword(password);
  const account = await store.createAccount(username, passwordHash);
  const token = await issueToken(account._id, account.username);

  return c.json(
    {
      token,
      user: {
        _id: account._id,
        username: account.username,
      },
    },
    201
  );
});

authRoutes.post('/login', validateJson(credentialsSchema), async (c) => {
  const { username, password } = c.req.valid('json');
  const store = getStore();

  const account = await store.findAccountByUsername(username);
  if (!account) {
    return c.json({ error: 'Usuário ou senha incorretos.' }, 401);
  }

  const isValid = await verifyPassword(password, account.passwordHash);
  if (!isValid) {
    return c.json({ error: 'Usuário ou senha incorretos.' }, 401);
  }

  const token = await issueToken(account._id, account.username);

  return c.json({
    token,
    user: {
      _id: account._id,
      username: account.username,
    },
  });
});
