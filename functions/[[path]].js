// KCL: block sensitive / probing paths with a real 404.
// Everything else falls through to the normal Pages static/SPA handling.
const BLOCKED_EXACT = new Set([
  '/.env',
  '/.env.local',
  '/.env.production',
  '/.dev.vars',
  '/.git',
  '/robots.txt',
  '/sitemap.xml',
]);
const BLOCKED_PREFIXES = ['/.git/', '/.svn/', '/.hg/', '/.well-known/'];
const BLOCKED_SUFFIXES = ['/.env'];
export async function onRequest(context) {
  const { request } = context;
  const url = new URL(request.url);
  const pathname = url.pathname;
  if (pathname === '/api' || pathname.startsWith('/api/')) return context.next();
  if (pathname === '/.well-known/security.txt') return context.next();
  const blocked =
    BLOCKED_EXACT.has(pathname) ||
    BLOCKED_PREFIXES.some((p) => pathname.startsWith(p)) ||
    BLOCKED_SUFFIXES.some((s) => pathname.endsWith(s));
  if (!blocked) return context.next();
  return new Response('Not Found\n', {
    status: 404,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
