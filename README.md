# Amigo Secreto — Backend API (Hono + TypeScript + Netlify Functions)

API RESTful serverless construída com **Hono** e **TypeScript**, pronta para deploy em **Netlify Functions** com baixíssimo *cold start*.

## Destaques Técnicos
- **Hono + Web Crypto JWT (`hono/jwt`)**
- **Segurança Nativa:** Hash de senhas via `node:crypto` (`scrypt` + `timingSafeEqual`) e isolamento de dados por `accountId` (anti-IDOR)
- **Sorteio em Ciclo Único ($O(n)$):** Algoritmo *Fisher-Yates* com CSPRNG (`crypto.randomInt`) garantindo zero auto-sorteio
- **Notificações Server-Side (EmailJS):** Envio automático dos resultados do sorteio diretamente pelo backend, sem expor chaves no cliente
- **Repositório Híbrido Sem N+1:**
  - **Produção (`MONGODB_URI`):** Driver oficial `mongodb` com cache global de conexão serverless e subdocumentos embutidos
  - **Desenvolvimento Local (sem `MONGODB_URI`):** Persistência automática em `.data/local-db.json`

## Rotas Principais
- `GET /health`
- `POST /auth/signup` | `POST /auth/login`
- `GET /groups` | `POST /groups` | `PATCH /groups/:groupId` | `DELETE /groups/:groupId`
- `POST /groups/:groupId/participants` | `PATCH /groups/:groupId/participants/:participantId` | `DELETE /groups/:groupId/participants/:participantId`
- `POST /groups/:groupId/shuffle`

## Comandos
```bash
npm install
npm run dev      # Servidor local rápido em http://localhost:3333
npm test         # Testes automatizados de ponta a ponta (node:test)
npm run build    # Verificação estrita TypeScript
```
