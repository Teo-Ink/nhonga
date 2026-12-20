// BFF: the seller accepts, declines or answers an offer with a price (AI-08).
import { forwardWithSession } from '../../../../../../lib/bff-forward';
import { withApi } from '../../../../../../lib/bff';

async function handlePOST(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await ctx.params;
  return forwardWithSession(`/deals/offers/${encodeURIComponent(id)}/respond`, 'POST', req);
}

export const POST = withApi(handlePOST);
