import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { authRoutes } from './routes/auth.routes';
import { groupsRoutes } from './routes/groups.routes';
import { getStore } from './repositories/store';

const api = new Hono();

api.get('/health', (c) => {
  return c.json({
    status: 'ok',
    service: 'api-amigo-secreto-hono',
    storage: getStore().driver,
  });
});

api.route('/auth', authRoutes);
api.route('/groups', groupsRoutes);

const app = new Hono();

app.use('*', async (c, next) => {
  const allowedOrigin = process.env.CORS_ORIGIN;
  const middleware = cors({
    origin: allowedOrigin && allowedOrigin.trim().length > 0 ? allowedOrigin.split(',') : '*',
    allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
  });
  return middleware(c, next);
});

app.onError((err, c) => {
  console.error('[API Error]:', err);
  return c.json({ error: 'Erro interno no servidor.' }, 500);
});

app.notFound((c) => {
  return c.json({ error: 'Rota não encontrada.' }, 404);
});

// Suporta chamadas diretas (/, /groups) e via caminho interno do Netlify Functions
app.route('/', api);
app.route('/.netlify/functions/api', api);

export default app;
