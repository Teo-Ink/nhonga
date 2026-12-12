// BFF: take a "Loja fundadora" place (GROW-09). No body.
import { withApi } from '../../../../lib/bff';
import { forwardWithSession } from '../../../../lib/bff-forward';

export const POST = withApi(() => forwardWithSession('/subscriptions/founders/claim', 'POST'));
