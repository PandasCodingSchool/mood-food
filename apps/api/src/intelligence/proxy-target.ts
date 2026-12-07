/**
 * Builds the upstream URL for a pass-through proxy and refuses anything that could leave its route family.
 *
 * `fetch()` resolves dot segments (`/api/swiggy/../kitchen-circle` → `/api/kitchen-circle`, `%2e%2e` too), so a
 * request that matched `swiggy/*` here could otherwise reach any route on the private intelligence service,
 * carrying the service key. We reject such requests outright rather than trying to normalise them.
 */
const ENCODED_DANGEROUS = /%(2e|2f|5c|00)/i;
// eslint-disable-next-line no-control-regex
const CONTROL_OR_BACKSLASH = /[\u0000-\u001f\u007f\\]/;

/** `rawUrl` is the request URL as received (path + query); `prefix` is e.g. `/api/swiggy`. Null = refuse. */
export function resolveProxyTarget(baseUrl: string, rawUrl: string, prefix: string): string | null {
  const queryAt = rawUrl.indexOf('?');
  const rawPath = queryAt === -1 ? rawUrl : rawUrl.slice(0, queryAt);

  if (!rawPath.startsWith('/')) return null;
  if (rawPath !== prefix && !rawPath.startsWith(`${prefix}/`)) return null;
  if (CONTROL_OR_BACKSLASH.test(rawUrl) || ENCODED_DANGEROUS.test(rawPath)) return null;
  if (rawPath.split('/').some((segment) => segment === '.' || segment === '..')) return null;
  if (rawPath.includes('//')) return null;

  let base: URL;
  let target: URL;
  try {
    base = new URL(baseUrl);
    target = new URL(rawUrl, base);
  } catch {
    return null;
  }
  // Belt and braces: whatever the parser made of it must still be inside the route family on the same host.
  if (target.origin !== base.origin) return null;
  if (target.pathname !== prefix && !target.pathname.startsWith(`${prefix}/`)) return null;
  return target.toString();
}
