import { serve } from '@hono/node-server';
import app from './app';
import { getStore } from './repositories/store';

const port = Number(process.env.PORT ?? 3333);

serve({ fetch: app.fetch, port }, (info) => {
  console.log(
    `🚀 API Amigo Secreto (Hono) rodando em http://localhost:${info.port} [storage: ${getStore().driver}]`
  );
});
