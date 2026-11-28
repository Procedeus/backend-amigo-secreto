import { randomInt } from 'node:crypto';
import type { ParticipantRecord } from '../types';

/**
 * Executa um sorteio de Amigo Secreto garantido em O(n) via Ciclo Hamiltoniano Aleatório.
 * - Usa CSPRNG nativo (crypto.randomInt)
 * - Garante matematicamente que ninguém tire a si mesmo (comparando por _id, não por nome)
 * - Evita sub-ciclos fechados (ex.: A <-> B isolados do restante do grupo)
 * - Preserva a ordem original de exibição dos participantes na tabela
 */
export function drawSecretSanta(participants: ParticipantRecord[]): ParticipantRecord[] {
  const total = participants.length;
  if (total < 3) {
    throw new Error('São necessários pelo menos 3 participantes para realizar o sorteio.');
  }

  const shuffled = [...participants];
  for (let i = total - 1; i > 0; i--) {
    const j = randomInt(0, i + 1);
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }

  const giftById = new Map<string, string>();
  for (let i = 0; i < total; i++) {
    const giver = shuffled[i];
    const receiver = shuffled[(i + 1) % total];
    giftById.set(giver._id, receiver.name);
  }

  return participants.map((participant) => ({
    ...participant,
    gift: giftById.get(participant._id) ?? '',
  }));
}
