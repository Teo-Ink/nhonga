// Where to get the mobile apps, for the sign-in page (APP-LINKS).
import { NextResponse } from 'next/server';
import { appLinks } from '../../../lib/app-links';

export const dynamic = 'force-dynamic';

export function GET(): Response {
  return NextResponse.json(appLinks());
}
