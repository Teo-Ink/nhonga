// GTM-09: who is not a person. Advertisers are told how many people saw and
// clicked their campaign, so pages asked for by search engines, link
// previews, uptime monitors and scripts must not count. Crude on purpose: a
// robot that hides its name is still counted, a person never is skipped.

const ROBOT =
  /bot\b|bot\/|crawler|spider|slurp|uptimerobot|monitor|pingdom|statuscake|lighthouse|pagespeed|headlesschrome|phantomjs|playwright|puppeteer|curl\/|wget\/|python-|httpclient|okhttp|go-http-client|node-fetch|axios\/|facebookexternalhit|whatsapp|telegrambot|slackbot|discordbot|linkedinbot|twitterbot|embedly|preview/i;

/** True for a user agent that is a robot, a monitor or a script. An empty
 *  user agent is a script too. */
export function isRobotUserAgent(ua: string | null | undefined): boolean {
  const s = (ua ?? '').trim();
  return s === '' || ROBOT.test(s);
}

/** True when the page being made was asked for by a robot. */
export async function isRobotRequest(): Promise<boolean> {
  try {
    const { headers } = await import('next/headers');
    return isRobotUserAgent((await headers()).get('user-agent'));
  } catch {
    // Outside a request: nobody is looking, so nothing should count.
    return true;
  }
}
