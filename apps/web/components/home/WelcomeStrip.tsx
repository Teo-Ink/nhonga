'use client';
import { useEffect, useState } from 'react';

// A short welcome on phones, on the first visit only (UX-32). The page decides
// with a cookie before it is sent, so nothing moves when it opens.
export const WELCOME_COOKIE = 'nh_hi';

export function WelcomeStrip({ text, close }: { text: string; close: string }) {
  const [open, setOpen] = useState(true);
  useEffect(() => {
    document.cookie = `${WELCOME_COOKIE}=1; path=/; max-age=31536000; samesite=lax`;
  }, []);
  if (!open) return null;
  return (
    <div className="welcomestrip">
      <p>{text}</p>
      <button type="button" aria-label={close} onClick={() => setOpen(false)}>
        ×
      </button>
    </div>
  );
}
