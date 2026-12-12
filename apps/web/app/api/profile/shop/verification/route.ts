// BFF: ask for the "Vendedor verificado" selo (GROW-02). No body.
import { withApi } from '../../../../../lib/bff';
import { forwardWithSession } from '../../../../../lib/bff-forward';

export const POST = withApi(() => forwardWithSession('/profile/shop/verification', 'POST'));
