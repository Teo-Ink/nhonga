/**
 * zod probes for `eval` once (`new Function("")`) to decide whether it may
 * compile fast parsers. Under the site's Content-Security-Policy that probe is
 * blocked: harmless, but every browser records a policy violation for it, and
 * Firefox prints one in the console of every page that validates a form.
 *
 * In a browser, tell zod not to try. The API keeps the compiled parsers.
 */
import { z } from 'zod';

if ('document' in globalThis) z.config({ jitless: true });
