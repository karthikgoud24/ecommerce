import { catalog, origin } from '../../lib/server/db'
export async function GET({ url }: { url: URL }) {
  const d = await catalog().catch(() => null),
    base = origin() || url.origin
  const pages = d
    ? [
        '/',
        '/shop',
        '/delivery',
        '/help',
        '/about',
        '/contact',
        '/policies',
        ...d.products.map((p) => '/product/' + p.slug),
        ...d.categories
          .filter((c) => d.products.some((p) => p.categories.includes(c.id)))
          .map((c) => '/category/' + c.id),
      ]
    : []
  return new Response(
    '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
      pages
        .flatMap((s) => [s, s === '/' ? '/te' : '/te' + s])
        .map((s) => '<url><loc>' + base + s + '</loc></url>')
        .join('') +
      '</urlset>',
    { headers: { 'content-type': 'application/xml' }, status: d ? 200 : 503 },
  )
}
