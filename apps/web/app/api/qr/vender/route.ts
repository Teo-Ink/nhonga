// The code a computer shows so a seller can carry on by phone, where the
// pictures are (UX-32). It only ever points to our own posting page.
import qrcode from 'qrcode-generator';
import { siteOrigin } from '../../../../lib/site';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  const qr = qrcode(0, 'M');
  qr.addData(`${await siteOrigin()}/vender/novo`);
  qr.make();
  return new Response(qr.createSvgTag({ cellSize: 4, margin: 8, scalable: true }), {
    headers: {
      'content-type': 'image/svg+xml; charset=utf-8',
      'cache-control': 'private, max-age=86400',
    },
  });
}
