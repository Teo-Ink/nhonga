// BFF for the staff console (SEC-02). Each console action maps to one ops
// route of the API, called with the signed-in person's own session: the API
// decides, by their staff role, whether the route exists for them. Anything
// not listed here is 404.
import { withApi } from '../../../../lib/bff';
import { forwardWithSession } from '../../../../lib/bff-forward';
import { type StaffMethod, staffRoute } from '../../../../lib/staff-routes';

async function handle(
  method: StaffMethod,
  req: Request,
  ctx: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  const { path } = await ctx.params;
  const target = staffRoute(method, path, new URL(req.url).searchParams);
  if (!target) return Response.json({ message: 'Não encontrado.' }, { status: 404 });
  return forwardWithSession(target, method, method === 'POST' ? req : undefined);
}

type Ctx = { params: Promise<{ path: string[] }> };
export const GET = withApi((req: Request, ctx: Ctx) => handle('GET', req, ctx));
export const POST = withApi((req: Request, ctx: Ctx) => handle('POST', req, ctx));
export const DELETE = withApi((req: Request, ctx: Ctx) => handle('DELETE', req, ctx));
