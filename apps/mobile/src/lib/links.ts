// Links that open the app from outside.
//
// nhonga://pagamento/<id> comes from the page the payment provider returns to
// after a top-up made in the app. The wallet screen that started the payment
// is already waiting for it and checks how it ended, so the link only needs
// to bring the person back to their account, not to a page of its own.
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  if (/(^|\/)pagamento(\/|$)/.test(path)) return '/conta';
  // nhonga://auth?code=… ends a Google/Facebook sign-in (AUTH-13). The
  // account screen that opened the browser reads the code itself.
  if (/^(nhonga:\/\/|\/)auth(\/|\?|$)/.test(path)) return '/conta';
  return path;
}
