import type { Handle, HandleServerError } from '@sveltejs/kit/hooks'
const dev = import.meta.env.DEV
import { live, local, origin, indexable, withDatabase } from './lib/server/db'
export const handle: Handle = (args) => withDatabase(async () => serve(args))
const serve: Handle = async ({ event, resolve }) => {
  const { url, request } = event
  const base = dev ? url.origin : origin()
  if (
    !['GET', 'HEAD'].includes(request.method) &&
    !(request.method === 'POST' && url.pathname === '/api/payments/webhook') &&
    !(
      import.meta.env.DEV &&
      local &&
      url.pathname.startsWith('/api/') &&
      (await import('./lib/server/dev')).forwardedDemo(event)
    ) &&
    (request.headers.get('origin') !== base ||
      url.origin !== base ||
      !base ||
      (dev && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
  )
    return new Response('Forbidden', { status: 403 })
  if (live() && base && url.origin !== base)
    return new Response(null, { status: 301, headers: { location: base + url.pathname + url.search } })
  const res = await resolve(event)
  const h = res.headers
  h.set('x-content-type-options', 'nosniff')
  h.set('x-frame-options', 'DENY')
  h.set('permissions-policy', 'geolocation=(self), camera=(), microphone=()')
  h.set('referrer-policy', 'no-referrer')
  if (!dev) h.set('strict-transport-security', 'max-age=31536000')
  const publicImage =
    ['GET', 'HEAD'].includes(request.method) &&
    url.pathname.startsWith('/uploads/') &&
    res.status === 200 &&
    h.get('content-type') === 'image/webp' &&
    !h.has('set-cookie')
  if (!publicImage) h.set('cache-control', 'private, no-store')
  if (
    !indexable() ||
    !base ||
    url.search ||
    /\/(admin|account|login|checkout|orders|cart|confirmation|api|search|receipt|profile|addresses|favourites)(\/|$)/.test(
      url.pathname,
    )
  )
    h.set('x-robots-tag', 'noindex, nofollow')
  return res
}
export const handleError: HandleServerError = ({ kind, error }) => {
  const id = crypto.randomUUID()
  console.error('request', kind, id, dev && error instanceof Error ? error.name : '')
  return { message: 'Request failed ' + id }
}
