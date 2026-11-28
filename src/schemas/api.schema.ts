import { z } from 'zod';
import { zValidator } from '@hono/zod-validator';

export const credentialsSchema = z.object({
  username: z
    .string({ required_error: 'Informe o nome de usuário.' })
    .trim()
    .min(5, 'O usuário deve ter pelo menos 5 caracteres.')
    .max(40, 'O usuário deve ter no máximo 40 caracteres.'),
  password: z
    .string({ required_error: 'Informe a senha.' })
    .min(6, 'A senha deve ter pelo menos 6 caracteres.')
    .max(128, 'A senha excede o limite permitido.'),
});

export const groupBodySchema = z.object({
  name: z
    .string({ required_error: 'Informe o nome do grupo.' })
    .trim()
    .min(2, 'O nome do grupo deve ter pelo menos 2 caracteres.')
    .max(60, 'O nome do grupo deve ter no máximo 60 caracteres.'),
});

export const participantBodySchema = z.object({
  name: z
    .string({ required_error: 'Informe o nome do participante.' })
    .trim()
    .min(2, 'O nome deve ter pelo menos 2 caracteres.')
    .max(60, 'O nome deve ter no máximo 60 caracteres.'),
  email: z
    .string({ required_error: 'Informe o e-mail do participante.' })
    .trim()
    .email('Informe um endereço de e-mail válido.'),
});

export function validateJson<T extends z.ZodTypeAny>(schema: T) {
  return zValidator('json', schema, (result, c) => {
    if (!result.success) {
      const firstIssue = result.error.issues[0];
      return c.json(
        {
          error: firstIssue?.message ?? 'Dados de entrada inválidos.',
        },
        400
      );
    }
  });
}
