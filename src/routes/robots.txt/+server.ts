import { indexable, origin } from '../../lib/server/db'
export function GET() {
  return new Response(
    'User-agent: *\n' +
      (indexable() && origin()
        ? 'Disallow: /admin\nDisallow: /api/\nSitemap: ' + origin() + '/sitemap.xml'
        : 'Disallow: /'),
    { headers: { 'content-type': 'text/plain' } },
  )
}
