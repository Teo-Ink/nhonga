// BFF: a shop's catalogue from a spreadsheet (GROW-07).
import { withApi } from '../../../../lib/bff';
import { forwardWithSession } from '../../../../lib/bff-forward';

export const POST = withApi((req: Request) =>
  forwardWithSession('/catalog/products/import', 'POST', req),
);
