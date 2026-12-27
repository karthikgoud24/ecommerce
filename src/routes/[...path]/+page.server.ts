import { error, redirect, type RequestEvent } from '@sveltejs/kit'
import { catalog, origin, local, indexable, worker, loginReady, cfg } from '../../lib/server/db'
import { empty } from '../../lib/model'
export async function load({ url, params }: RequestEvent) {
  const path = params.path || ''
  const [route = '', slug = '', more] = path.split('/')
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
      redirect(301, '/product/' + db.redirects[slug])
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
    route,
    slug,
    offline: !result,
    origin: origin() || url.origin,
    local,
    live: indexable(),
    siteKey: worker && loginReady() ? cfg().TURNSTILE_SITE : undefined,
    whatsapp: !!(local || cfg().WHATSAPP_CHANNEL),
    auth: !!loginReady(),
    params: Object.fromEntries(url.searchParams),
    path: url.pathname,
  }
}
