// BFF: offers on the signed-in seller's shop (AI-08).
import { forwardWithSession } from '../../../../../lib/bff-forward';
import { withApi } from '../../../../../lib/bff';

export const GET = withApi(() => forwardWithSession('/deals/offers/incoming', 'GET'));
