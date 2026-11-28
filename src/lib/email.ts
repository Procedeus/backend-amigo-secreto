import type { DrawNotificationResult, ParticipantRecord } from '../types';

const EMAILJS_ENDPOINT = 'https://api.emailjs.com/api/v1.0/email/send';

export interface EmailJsEnvConfig {
  serviceId?: string;
  templateId?: string;
  publicKey?: string;
  privateKey?: string;
}

export async function notifyDrawParticipants(
  participants: ParticipantRecord[],
  envConfig?: EmailJsEnvConfig,
  fetchFn: typeof fetch = fetch
): Promise<DrawNotificationResult> {
  const serviceId = (envConfig?.serviceId ?? process.env.EMAILJS_SERVICE_ID ?? '').trim();
  const templateId = (envConfig?.templateId ?? process.env.EMAILJS_TEMPLATE_ID ?? '').trim();
  const publicKey = (envConfig?.publicKey ?? process.env.EMAILJS_PUBLIC_KEY ?? '').trim();
  const privateKey = (envConfig?.privateKey ?? process.env.EMAILJS_PRIVATE_KEY ?? '').trim();

  if (!serviceId || !templateId || !publicKey) {
    return {
      total: participants.length,
      sent: 0,
      failed: 0,
      skippedConfig: true,
    };
  }

  const results = await Promise.allSettled(
    participants.map(async (participant) => {
      const response = await fetchFn(EMAILJS_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          service_id: serviceId,
          template_id: templateId,
          user_id: publicKey,
          ...(privateKey ? { accessToken: privateKey } : {}),
          template_params: {
            giftedName: participant.gift,
            giftName: participant.name,
            giftEmail: participant.email,
          },
        }),
      });

      if (!response.ok) {
        const details = await response.text().catch(() => '');
        console.error(`[EmailJS Error]: HTTP ${response.status} ${details}`.trim());
        throw new Error(`EmailJS HTTP ${response.status}`);
      }
    })
  );

  const sent = results.filter((r) => r.status === 'fulfilled').length;

  return {
    total: participants.length,
    sent,
    failed: participants.length - sent,
    skippedConfig: false,
  };
}
