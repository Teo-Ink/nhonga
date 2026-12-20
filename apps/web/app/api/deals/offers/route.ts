// BFF: send price offers (AI-08), one per listing.
import { forwardWithSession } from '../../../../lib/bff-forward';
import { withApi } from '../../../../lib/bff';

export const POST = withApi((req: Request) => forwardWithSession('/deals/offers', 'POST', req));
