// BFF: how this environment can send a sign-in code (AUTH-12): WhatsApp, SMS
// or both. Public and static until the next deploy.
import { apiFetch, withApi } from '../../../../lib/bff';

async function handleGET(): Promise<Response> {
  try {
    const res = await apiFetch('/auth/otp/channels', { next: { revalidate: 300 } });
    if (!res.ok) return Response.json({ channels: ['sms'] });
    return Response.json(await res.json());
  } catch {
    return Response.json({ channels: ['sms'] });
  }
}

export const GET = withApi(handleGET);
