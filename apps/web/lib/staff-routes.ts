// Console paths of the staff BFF (SEC-02) and the API route each one stands
// for. Anything not listed here does not exist.
export type StaffMethod = 'GET' | 'POST' | 'DELETE';
const SEG = /^[A-Za-z0-9-]{1,64}$/;

/** The API path for a console path, or null when there is no such action. */
export function staffRoute(
  method: StaffMethod,
  path: string[],
  search: URLSearchParams,
): string | null {
  if (!path.every((p) => SEG.test(p))) return null;
  const [a, b, c] = path;
  const qs = (keys: string[]): string => {
    const out = new URLSearchParams();
    for (const k of keys) {
      const v = search.get(k);
      if (v) out.set(k, v);
    }
    const text = out.toString();
    return text ? `?${text}` : '';
  };
  const n = path.length;
  if (method === 'GET') {
    if (n === 1 && a === 'me') return '/staff/me';
    if (n === 1 && a === 'members') return '/staff';
    if (n === 1 && a === 'audit') return `/staff/audit${qs(['limit', 'before'])}`;
    if (n === 1 && a === 'complaints') return `/complaints/admin${qs(['status'])}`;
    if (n === 2 && a === 'payments') return `/checkout/admin/${b}`;
    if (n === 1 && a === 'campaigns') return '/ads/admin';
    if (n === 1 && a === 'promotions') return '/promotions/admin/active';
    if (n === 1 && a === 'verification') return '/profile/admin/verification';
    if (n === 1 && a === 'alerts') return '/catalog/admin/alerts';
    if (n === 1 && a === 'messages') return '/conversations/admin/reports';
    if (n === 1 && a === 'reviews') return '/vendors/admin/reviews';
    if (n === 1 && a === 'disputes') return '/purchases/admin/disputes';
    if (n === 1 && a === 'moderation') return `/moderation/admin/cases${qs(['status'])}`;
  }
  if (method === 'POST') {
    if (n === 1 && a === 'members') return '/staff';
    // SEC-29: the caller's own authenticator app.
    if (n === 2 && a === 'second-factor' && (b === 'start' || b === 'check')) {
      return `/staff/second-factor/${b}`;
    }
    if (n === 1 && a === 'campaigns') return '/ads/admin';
    if (n === 2 && a === 'diagnostics' && b === 'error-test') return '/health/admin/error-test';
    if (n === 3 && a === 'complaints' && c === 'resolve') return `/complaints/admin/${b}/resolve`;
    if (n === 3 && a === 'payments' && c === 'refund') return `/checkout/admin/${b}/refund`;
    if (n === 4 && a === 'payments' && c === 'refund' && path[3] === 'confirm') {
      return `/checkout/admin/${b}/refund/confirm`;
    }
    if (n === 3 && a === 'disputes' && c === 'return') return `/purchases/admin/${b}/return`;
    if (n === 3 && a === 'disputes' && c === 'decide') return `/purchases/admin/${b}/decide`;
    if (n === 3 && a === 'campaigns' && c === 'end') return `/ads/admin/${b}/end`;
    if (n === 2 && a === 'verification') return `/profile/admin/verification/${b}`;
    if (n === 3 && a === 'shops' && (c === 'suspend' || c === 'restore')) {
      return `/profile/admin/shops/${b}/${c}`;
    }
    if (n === 3 && a === 'alerts' && (c === 'suspend' || c === 'dismiss')) {
      return `/catalog/admin/products/${b}/${c}`;
    }
    if (n === 3 && a === 'moderation' && (c === 'approve' || c === 'remove' || c === 'dismiss')) {
      return `/moderation/admin/cases/${b}/${c}`;
    }
    if (n === 3 && a === 'reviews' && c === 'remove') return `/vendors/admin/reviews/${b}/remove`;
    if (n === 3 && a === 'messages' && (c === 'remove' || c === 'dismiss')) {
      return `/conversations/admin/messages/${b}/${c}`;
    }
  }
  if (method === 'DELETE' && n === 2 && a === 'members') return `/staff/${b}`;
  if (method === 'DELETE' && n === 3 && a === 'members' && c === 'second-factor') {
    return `/staff/${b}/second-factor`;
  }
  return null;
}
