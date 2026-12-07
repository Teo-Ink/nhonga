import { withApi } from '../../../lib/bff';
import { forwardWithSession } from '../../../lib/bff-forward';

// Self-serve campaign booking: forwards the campaign to the API (book, mock
// pay, activate). Booking needs an account (SEC-09), so the session goes with
// it; without one the answer is a 401 the form turns into "sign in first".
// Path is /api/spot (not /api/ads) so ad blockers don't block it.
async function handlePOST(req: Request): Promise<Response> {
  return forwardWithSession('/ads', 'POST', req);
}

export const POST = withApi(handlePOST);
