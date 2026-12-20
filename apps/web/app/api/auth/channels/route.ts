// BFF: how sign-in codes are sent. SMS only since 20 Dec 2026 (Cognito); kept
// for pages cached before the change. Public and static until the next deploy.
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
