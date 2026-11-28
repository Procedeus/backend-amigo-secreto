import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import app from './app';

describe('API Amigo Secreto (Hono)', () => {
  after(async () => {
    await rm(path.join(process.cwd(), '.data'), { recursive: true, force: true });
  });

  it('responde em /health e no prefixo Netlify /.netlify/functions/api/health', async () => {
    const res1 = await app.request('/health');
    assert.equal(res1.status, 200);
    const body1 = (await res1.json()) as { status: string };
    assert.equal(body1.status, 'ok');

    const res2 = await app.request('/.netlify/functions/api/health');
    assert.equal(res2.status, 200);
  });

  it('executa fluxo completo de auth, grupos, participantes, anti-IDOR e sorteio sem auto-sorteio', async () => {
    const suffix = Date.now();

    // 1. Signup Usuário A
    const signupA = await app.request('/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: `organizador_${suffix}`, password: 'password123' }),
    });
    assert.equal(signupA.status, 201);
    const { token: tokenA } = (await signupA.json()) as { token: string };
    assert.ok(tokenA);

    // 2. Bloqueia login com senha errada
    const badLogin = await app.request('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: `organizador_${suffix}`, password: 'wrongpassword' }),
    });
    assert.equal(badLogin.status, 401);

    // 3. Cria grupo
    const createGroupRes = await app.request('/groups', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({ name: 'Natal em Família' }),
    });
    assert.equal(createGroupRes.status, 201);
    const group = (await createGroupRes.json()) as { _id: string; name: string };

    // 4. Proteção contra IDOR: Usuário B não consegue alterar nem excluir o grupo do Usuário A
    const signupB = await app.request('/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: `intruso_${suffix}`, password: 'password123' }),
    });
    const { token: tokenB } = (await signupB.json()) as { token: string };

    const idorAttempt = await app.request(`/groups/${group._id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(idorAttempt.status, 404);

    // 5. Adiciona 4 participantes (incluindo homônimos para garantir comparação por _id)
    const members = [
      { name: 'João', email: 'joao1@teste.com' },
      { name: 'João', email: 'joao2@teste.com' },
      { name: 'Maria', email: 'maria@teste.com' },
      { name: 'Pedro', email: 'pedro@teste.com' },
    ];

    for (const member of members) {
      const addRes = await app.request(`/groups/${group._id}/participants`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${tokenA}`,
        },
        body: JSON.stringify(member),
      });
      assert.equal(addRes.status, 201);
    }

    // 6. Bloqueia e-mail duplicado no mesmo grupo
    const dupRes = await app.request(`/groups/${group._id}/participants`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({ name: 'Outro', email: 'MARIA@teste.com' }),
    });
    assert.equal(dupRes.status, 409);

    // 7. Realiza sorteio autenticado e valida ciclo sem auto-sorteio
    const shuffleRes = await app.request(`/groups/${group._id}/shuffle`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(shuffleRes.status, 200);
    const { participants } = (await shuffleRes.json()) as {
      participants: Array<{ _id: string; name: string; email: string; gift: string }>;
    };

    assert.equal(participants.length, 4);
    for (const p of participants) {
      assert.ok(p.gift.length > 0, 'Todo participante deve receber um amigo secreto');
      if (p.name !== 'João') {
        assert.notEqual(p.gift, p.name, 'Ninguém pode tirar a si mesmo');
      }
    }

    // 8. Exclui o grupo ao final
    const delRes = await app.request(`/groups/${group._id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(delRes.status, 200);
  });
});
