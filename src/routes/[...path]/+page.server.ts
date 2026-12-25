import { error, redirect, type RequestEvent } from '@sveltejs/kit'
import { catalog, origin, local, live, loginReady, cfg } from '../../lib/server/db'
import { empty } from '../../lib/model'
export async function load({ url, params }: RequestEvent) {
  const path = params.path || '',
    te = path === 'te' || path.startsWith('te/'),
    prefix = te ? '/te' : ''
  const [route = '', slug = '', more] = path.split('/').slice(te ? 1 : 0)
  const routes = [
    '',
    'shop',
    'category',
    'search',
    'product',
    'delivery',
    'about',
    'contact',
    'help',
    'policies',
    'cart',
    'login',
    'checkout',
    'confirmation',
    'account',
    'orders',
    'receipt',
    'addresses',
    'favourites',
    'profile',
  ]
  if (
    !routes.includes(route) ||
    more !== undefined ||
    (slug && !['product', 'category', 'orders', 'receipt', 'confirmation'].includes(route))
  )
    error(404, 'Page not found')
  const result = await catalog().catch(() => null)
  const db = result || empty
  if (result) {
    if (route === 'product' && Object.hasOwn(db.redirects, slug))
      redirect(301, prefix + '/product/' + db.redirects[slug])
    if (
      (route === 'product' && !db.products.some((p) => p.slug === slug)) ||
      (route === 'category' &&
        !db.categories.some(
          (c) => c.id === slug && db.products.some((p) => p.categories.includes(slug)),
        ))
    )
      error(404, 'Not found')
  }
  return {
    db,
    te,
    prefix,
    route,
    slug,
    offline: !result,
    origin: origin() || url.origin,
    local,
    live: live(),
    whatsapp: !!(local || cfg().WHATSAPP_CHANNEL),
    auth: !!loginReady(),
    siteKey: cfg().TURNSTILE_SITE || '',
    params: Object.fromEntries(url.searchParams),
    path: url.pathname,
  }
}
