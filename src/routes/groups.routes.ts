import { Hono } from 'hono';
import { authMiddleware } from '../middleware/auth';
import {
  groupBodySchema,
  participantBodySchema,
  validateJson,
} from '../schemas/api.schema';
import { getStore } from '../repositories/store';
import { drawSecretSanta } from '../lib/shuffle';
import { notifyDrawParticipants } from '../lib/email';
import type { AppBindings } from '../types';

export const groupsRoutes = new Hono<AppBindings>();

groupsRoutes.use('*', authMiddleware);

groupsRoutes.get('/', async (c) => {
  const accountId = c.get('accountId');
  const groups = await getStore().listGroups(accountId);
  return c.json(groups);
});

groupsRoutes.post('/', validateJson(groupBodySchema), async (c) => {
  const accountId = c.get('accountId');
  const { name } = c.req.valid('json');
  const created = await getStore().createGroup(accountId, name);
  return c.json(created, 201);
});

groupsRoutes.patch('/:groupId', validateJson(groupBodySchema), async (c) => {
  const accountId = c.get('accountId');
  const groupId = c.req.param('groupId');
  const { name } = c.req.valid('json');

  const updated = await getStore().renameGroup(accountId, groupId, name);
  if (!updated) {
    return c.json({ error: 'Grupo não encontrado.' }, 404);
  }

  return c.json(updated);
});

groupsRoutes.delete('/:groupId', async (c) => {
  const accountId = c.get('accountId');
  const groupId = c.req.param('groupId');

  const deleted = await getStore().deleteGroup(accountId, groupId);
  if (!deleted) {
    return c.json({ error: 'Grupo não encontrado.' }, 404);
  }

  return c.json({ _id: deleted._id });
});

groupsRoutes.post(
  '/:groupId/participants',
  validateJson(participantBodySchema),
  async (c) => {
    const accountId = c.get('accountId');
    const groupId = c.req.param('groupId');
    const payload = c.req.valid('json');

    const result = await getStore().addParticipant(accountId, groupId, payload);
    if ('error' in result) {
      if (result.error === 'DUPLICATE_EMAIL') {
        return c.json({ error: 'Este e-mail já está cadastrado neste grupo.' }, 409);
      }
      return c.json({ error: 'Grupo não encontrado.' }, 404);
    }

    return c.json(result, 201);
  }
);

groupsRoutes.patch(
  '/:groupId/participants/:participantId',
  validateJson(participantBodySchema),
  async (c) => {
    const accountId = c.get('accountId');
    const groupId = c.req.param('groupId');
    const participantId = c.req.param('participantId');
    const payload = c.req.valid('json');

    const result = await getStore().updateParticipant(
      accountId,
      groupId,
      participantId,
      payload
    );

    if ('error' in result) {
      if (result.error === 'DUPLICATE_EMAIL') {
        return c.json({ error: 'Este e-mail já está cadastrado neste grupo.' }, 409);
      }
      return c.json({ error: 'Participante ou grupo não encontrado.' }, 404);
    }

    return c.json(result);
  }
);

groupsRoutes.delete('/:groupId/participants/:participantId', async (c) => {
  const accountId = c.get('accountId');
  const groupId = c.req.param('groupId');
  const participantId = c.req.param('participantId');

  const result = await getStore().removeParticipant(accountId, groupId, participantId);
  if (!result) {
    return c.json({ error: 'Participante ou grupo não encontrado.' }, 404);
  }

  return c.json(result);
});

groupsRoutes.post('/:groupId/shuffle', async (c) => {
  const accountId = c.get('accountId');
  const groupId = c.req.param('groupId');
  const store = getStore();

  const group = await store.getGroup(accountId, groupId);
  if (!group) {
    return c.json({ error: 'Grupo não encontrado.' }, 404);
  }

  if (group.users.length < 3) {
    return c.json(
      { error: 'São necessários pelo menos 3 participantes para realizar o sorteio.' },
      400
    );
  }

  const shuffledParticipants = drawSecretSanta(group.users);
  const updatedGroup = await store.saveShuffledParticipants(
    accountId,
    groupId,
    shuffledParticipants
  );

  if (!updatedGroup) {
    return c.json({ error: 'Falha ao salvar o sorteio do grupo.' }, 500);
  }

  const notifications = await notifyDrawParticipants(shuffledParticipants);

  return c.json({
    group: updatedGroup,
    participants: shuffledParticipants,
    notifications,
  });
});
