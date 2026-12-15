/**
 * The `Domain` for the session cookie: `configured` (from `AUTH_COOKIE_DOMAIN`, e.g.
 * `.parametricall.dev`) when `host` is that domain or under it, otherwise undefined, which makes
 * a host-only cookie.
 *
 * The same rule as home-apps' `@home/identity/claims` `cookieDomain` (the contract in plan 018).
 * Production leaves `AUTH_COOKIE_DOMAIN` unset while this site is on `hot-shots.dev`, which
 * isn't under `parametricall.dev` (docs/adr/0012): a browser drops a cookie whose domain isn't
 * the site's own, so the check is what keeps a wrong setting from breaking sign-in.
 */
export function cookieDomain(
  host: string | undefined,
  configured: string | undefined,
): string | undefined {
  if (!host || !configured) return undefined;
  const domain = configured.trim().replace(/^\./, "").toLowerCase();
  if (!domain) return undefined;
  const hostname = host.toLowerCase().replace(/:\d+$/, "");
  return hostname === domain || hostname.endsWith(`.${domain}`) ? `.${domain}` : undefined;
}
