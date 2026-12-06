// BFF: the signed-in person's details and, when they sell, their shop's (ACC-01).
import { withApi } from '../../../lib/bff';
import { forwardWithSession } from '../../../lib/bff-forward';

export const GET = withApi(() => forwardWithSession('/profile', 'GET'));
