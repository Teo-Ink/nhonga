/**
 * Apple counts listing boosts, Pro plans and the wallet that pays for them as
 * digital services, which an iOS app may sell only through Apple's in-app
 * purchase (App Review Guideline 3.1.1). Until that exists, the iPhone app
 * sells nothing: no wallet, plans or boosts, and no prices or links for them.
 * Sellers buy them on the website. Android and the web are unchanged.
 * Call it with Platform.OS.
 */
export function sellsDigitalServices(os: string): boolean {
  return os !== 'ios';
}

/**
 * Apple asks apps that offer Google or Facebook sign-in to offer Sign in with
 * Apple as well (App Review Guideline 4.8). Until that exists, the iPhone app
 * signs in with the SMS code only; Android keeps Google and Facebook.
 */
export function offersSocialSignIn(os: string): boolean {
  return os !== 'ios';
}
