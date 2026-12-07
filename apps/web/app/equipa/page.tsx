import type { Metadata } from 'next';
import { StaffConsole } from '../../components/staff/StaffConsole';

export const metadata: Metadata = { title: 'Equipa · Nhonga', robots: { index: false } };

// Staff console (SEC-02). The page is the same for everyone; what it shows is
// decided by the API from the signed-in person's staff role. Someone who is
// not staff sees "page not found".
export default function StaffPage() {
  return <StaffConsole />;
}
