// BFF: the seller's Modo IA appearances this month and plan (AI-08).
import { forwardWithSession } from '../../../../lib/bff-forward';
import { withApi } from '../../../../lib/bff';

export const GET = withApi(() => forwardWithSession('/deals/ai-status', 'GET'));
