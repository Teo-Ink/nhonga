import type { Metadata } from 'next';
import type { ReactNode } from 'react';

// Useful to people already here, not to someone searching Google (SEO-01).
export const metadata: Metadata = {
  title: 'Entrar ou criar conta | Nhonga',
  robots: { index: false },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
