import type { Metadata } from 'next';
import type { ReactNode } from 'react';

// The page itself is a client component; its tab title is set here.
export const metadata: Metadata = { title: 'Convide amigos · Nhonga', robots: { index: false } };

export default function InviteLayout({ children }: { children: ReactNode }) {
  return children;
}
