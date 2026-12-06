// BFF: change my name or e-mail (ACC-01).
import { withApi } from '../../../../lib/bff';
import { forwardWithSession } from '../../../../lib/bff-forward';

export const PATCH = withApi((req: Request) => forwardWithSession('/profile/me', 'PATCH', req));
