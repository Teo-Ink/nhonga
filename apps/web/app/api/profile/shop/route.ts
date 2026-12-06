// BFF: change my shop's name, place and contact numbers (ACC-01).
import { withApi } from '../../../../lib/bff';
import { forwardWithSession } from '../../../../lib/bff-forward';

export const PATCH = withApi((req: Request) => forwardWithSession('/profile/shop', 'PATCH', req));
