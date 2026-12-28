// Chrome on Android reads the sign-in SMS for the page (WebOTP, AUTH-15): the
// message ends with "@nhonga.co.mz #123456", so only this site is offered it.
// Safari uses the same line for its own suggestion above the keyboard. Other
// browsers have neither, and the person types the code.
type OtpCredential = { code?: string } | null;

/** Waits for one SMS; the returned function gives up waiting. */
export function listenForSmsCode(onCode: (code: string) => void): () => void {
  const stop = new AbortController();
  if (typeof window !== 'undefined' && 'OTPCredential' in window) {
    navigator.credentials
      .get({ otp: { transport: ['sms'] }, signal: stop.signal } as CredentialRequestOptions)
      .then((c) => {
        const code = (c as OtpCredential)?.code ?? '';
        if (!stop.signal.aborted && /^\d{6}$/.test(code)) onCode(code);
      })
      .catch(() => undefined); // refused, timed out, or given up: type it
  }
  return () => stop.abort();
}
